import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { logger } from '../utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Always resolve to backend/uploads regardless of process.cwd()
const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');
const SUPABASE_BUCKET = process.env.SUPABASE_STORAGE_BUCKET || 'media';

if (!fs.existsSync(UPLOADS_DIR)) {
  try {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  } catch (err) {
    logger.error('Failed to create uploads directory:', err);
  }
}

let bucketReady = false;

/**
 * Ensure the Supabase Storage bucket exists and is public.
 */
const ensureSupabaseBucket = async (supabase) => {
  if (bucketReady) return true;
  try {
    const { data: existing, error: getErr } = await supabase.storage.getBucket(SUPABASE_BUCKET);
    if (existing && !getErr) {
      if (!existing.public) return false;
      bucketReady = true;
      return true;
    }
    const { error: createErr } = await supabase.storage.createBucket(SUPABASE_BUCKET, {
      public: true,
      fileSizeLimit: 10 * 1024 * 1024
    });
    if (!createErr || createErr.message?.toLowerCase().includes('already exists')) {
      bucketReady = true;
      return true;
    }
    logger.warn('Could not ensure Supabase Storage bucket:', createErr.message);
    return false;
  } catch (err) {
    logger.warn('Supabase bucket check failed:', err.message);
    return false;
  }
};

/**
 * Upload a local file to Supabase Storage when live Supabase is active.
 * Returns { url, relative_url, storage } (falls back to local /uploads/<filename>).
 */
const resolveStorageUrls = async (req, filePath, filename, mimeType) => {
  const host = req.get('host') || 'localhost:5002';
  const protocol = req.protocol || 'http';
  const localUrl = `${protocol}://${host}/uploads/${filename}`;
  const localRelativeUrl = `/uploads/${filename}`;

  if (isUsingLiveSupabase()) {
    try {
      const supabase = getSupabase();
      const ready = await ensureSupabaseBucket(supabase);
      if (ready) {
        const fileBuffer = fs.readFileSync(filePath);
        const { error: uploadErr } = await supabase.storage
          .from(SUPABASE_BUCKET)
          .upload(filename, fileBuffer, {
            contentType: mimeType || 'image/png',
            upsert: true
          });

        if (!uploadErr) {
          const { data: pub } = supabase.storage
            .from(SUPABASE_BUCKET)
            .getPublicUrl(filename);
          if (pub?.publicUrl) {
            return {
              url: pub.publicUrl,
              relative_url: pub.publicUrl,
              storage: 'supabase'
            };
          }
        } else {
          logger.warn('Supabase storage upload failed, using local storage:', uploadErr.message);
        }
      }
    } catch (err) {
      logger.warn('Supabase storage error, using local storage:', err.message);
    }
  }

  return {
    url: localUrl,
    relative_url: localRelativeUrl,
    storage: 'local'
  };
};

export async function uploadGameImage(req, res) {
  const target = req.body?.target || 'logo';
  if (!req.file || !['logo', 'banner'].includes(target)) {
    return res.status(400).json({ success:false, message:'Choose a game icon or banner image.' });
  }
  let output;
  try {
    const image = sharp(req.file.buffer, { limitInputPixels: 25000000, failOn:'error' });
    const {format, pages} = await image.metadata();
    if (!['jpeg','png','webp'].includes(format) || pages > 1) throw new Error('Unsupported format');
    const [width, height] = target === 'logo' ? [512,512] : [1600,900];
    output = await image.rotate().resize(width, height, {fit:'cover', position:'center'})
      .webp({quality:90}).toBuffer();
  } catch {
    return res.status(422).json({success:false, message:'Choose a valid, still PNG, JPEG or WebP image up to 25 megapixels.'});
  }

  const filename = 'game-' + target + '-' + randomUUID() + '.webp';
  const live = isUsingLiveSupabase();
  try {
    let url;
    if (live) {
      const client = getSupabase();
      const {data:existing,error:bucketError} = await client.storage.getBucket(SUPABASE_BUCKET);
      if (bucketError || !existing?.public) throw new Error('Existing public media bucket unavailable');
      const bucket = client.storage.from(SUPABASE_BUCKET);
      const {error} = await bucket.upload(filename, output, {contentType:'image/webp', upsert:false});
      if (error) throw error;
      url = bucket.getPublicUrl(filename).data.publicUrl;
    } else {
      await fs.promises.writeFile(path.join(UPLOADS_DIR,filename),output,{flag:'wx'});
      url = req.protocol + '://' + req.get('host') + '/uploads/' + filename;
    }
    return res.status(201).json({success:true,data:{url,filename,target,storage:live ? 'supabase' : 'local'}});
  } catch (error) {
    logger.warn('Game artwork storage failed', {reason:error.message});
    return res.status(503).json({success:false,message:'Image storage unavailable. Please retry before saving.'});
  }
}

/**
 * Handle single image upload
 */
export const uploadSingleImage = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No image file uploaded',
        error: 'NO_FILE_PROVIDED'
      });
    }

    const filename = req.file.filename;
    const storageInfo = await resolveStorageUrls(
      req,
      req.file.path,
      filename,
      req.file.mimetype
    );

    const mediaInfo = {
      filename,
      original_name: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
      url: storageInfo.url,
      relative_url: storageInfo.relative_url,
      storage: storageInfo.storage,
      uploaded_at: new Date().toISOString()
    };

    logger.info(`Image uploaded successfully (${storageInfo.storage}): ${filename} (${req.file.size} bytes)`);

    return res.status(201).json({
      success: true,
      message: 'Image uploaded successfully',
      data: mediaInfo
    });
  } catch (err) {
    logger.error('Error uploading single image:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to process image upload',
      error: err.message
    });
  }
};

/**
 * Handle multiple images upload
 */
export const uploadMultipleImages = async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No image files uploaded',
        error: 'NO_FILES_PROVIDED'
      });
    }

    const uploadedList = await Promise.all(
      req.files.map(async (file) => {
        const storageInfo = await resolveStorageUrls(
          req,
          file.path,
          file.filename,
          file.mimetype
        );
        return {
          filename: file.filename,
          original_name: file.originalname,
          mimetype: file.mimetype,
          size: file.size,
          url: storageInfo.url,
          relative_url: storageInfo.relative_url,
          storage: storageInfo.storage,
          uploaded_at: new Date().toISOString()
        };
      })
    );

    logger.info(`Uploaded ${uploadedList.length} images`);

    return res.status(201).json({
      success: true,
      message: `Successfully uploaded ${uploadedList.length} images`,
      data: {
        count: uploadedList.length,
        images: uploadedList
      }
    });
  } catch (err) {
    logger.error('Error uploading multiple images:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to process batch image upload',
      error: err.message
    });
  }
};

/**
 * Handle Base64 Image Upload
 */
export const uploadBase64Image = async (req, res) => {
  try {
    const { base64Data, filename: customName } = req.body;

    if (!base64Data) {
      return res.status(400).json({
        success: false,
        message: 'No base64 image data provided',
        error: 'NO_BASE64_PROVIDED'
      });
    }

    // Extract mime type and base64 string
    const matches = base64Data.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
    let mimeType = 'image/png';
    let rawBase64 = base64Data;

    if (matches && matches.length === 3) {
      mimeType = matches[1];
      rawBase64 = matches[2];
    }

    let ext = 'png';
    if (mimeType.includes('jpeg') || mimeType.includes('jpg')) ext = 'jpg';
    else if (mimeType.includes('webp')) ext = 'webp';
    else if (mimeType.includes('svg')) ext = 'svg';
    else if (mimeType.includes('gif')) ext = 'gif';

    const cleanCustomName = customName ? customName.replace(/[^a-zA-Z0-9_-]/g, '') : 'img';
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    const filename = `${cleanCustomName}-${uniqueSuffix}.${ext}`;
    const filePath = path.join(UPLOADS_DIR, filename);

    const buffer = Buffer.from(rawBase64, 'base64');
    fs.writeFileSync(filePath, buffer);

    const storageInfo = await resolveStorageUrls(req, filePath, filename, mimeType);

    const mediaInfo = {
      filename,
      original_name: customName || filename,
      mimetype: mimeType,
      size: buffer.length,
      url: storageInfo.url,
      relative_url: storageInfo.relative_url,
      storage: storageInfo.storage,
      uploaded_at: new Date().toISOString()
    };

    return res.status(201).json({
      success: true,
      message: 'Base64 image converted and saved successfully',
      data: mediaInfo
    });
  } catch (err) {
    logger.error('Error saving base64 image:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to save base64 image',
      error: err.message
    });
  }
};

/**
 * List all uploaded images (Supabase + local) & public assets for the Media Library
 */
export const getGalleryImages = async (req, res) => {
  try {
    const host = req.get('host') || 'localhost:5002';
    const protocol = req.protocol || 'http';

    const mediaList = [];
    const seenFilenames = new Set();

    // 1. Read files from Supabase Storage if active
    if (isUsingLiveSupabase()) {
      try {
        const supabase = getSupabase();
        const ready = await ensureSupabaseBucket(supabase);
        if (ready) {
          const { data: supaFiles, error: listErr } = await supabase.storage
            .from(SUPABASE_BUCKET)
            .list('', { limit: 100, sortBy: { column: 'created_at', order: 'desc' } });

          if (!listErr && Array.isArray(supaFiles)) {
            for (const f of supaFiles) {
              if (!f.name || f.name.startsWith('.')) continue;
              const { data: pub } = supabase.storage
                .from(SUPABASE_BUCKET)
                .getPublicUrl(f.name);
              if (pub?.publicUrl) {
                seenFilenames.add(f.name);
                mediaList.push({
                  id: `supa_${f.id || f.name}`,
                  name: f.name,
                  filename: f.name,
                  url: pub.publicUrl,
                  relative_url: pub.publicUrl,
                  size: f.metadata?.size || 0,
                  created_at: f.created_at || new Date().toISOString(),
                  source: 'uploads',
                  storage: 'supabase'
                });
              }
            }
          }
        }
      } catch (err) {
        logger.warn('Could not list Supabase storage files:', err.message);
      }
    }

    // 2. Read files from backend /uploads directory
    if (fs.existsSync(UPLOADS_DIR)) {
      const files = fs.readdirSync(UPLOADS_DIR);
      for (const f of files) {
        if (seenFilenames.has(f)) continue;
        const fullPath = path.join(UPLOADS_DIR, f);
        try {
          const stats = fs.statSync(fullPath);
          if (stats.isFile()) {
            const ext = path.extname(f).toLowerCase();
            if (['.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif', '.avif'].includes(ext)) {
              mediaList.push({
                id: `upload_${f}`,
                name: f,
                filename: f,
                url: `${protocol}://${host}/uploads/${f}`,
                relative_url: `/uploads/${f}`,
                size: stats.size,
                created_at: stats.mtime.toISOString(),
                source: 'uploads',
                storage: 'local'
              });
            }
          }
        } catch (e) {
          // ignore single file error
        }
      }
    }

    // 3. Read existing built-in assets from frontend public assets if accessible
    const frontendAssetsDir = path.resolve(__dirname, '../../../frontend/public/assets');
    if (fs.existsSync(frontendAssetsDir)) {
      try {
        const rootAssets = fs.readdirSync(frontendAssetsDir);
        for (const item of rootAssets) {
          const full = path.join(frontendAssetsDir, item);
          const st = fs.statSync(full);
          if (st.isFile()) {
            const ext = path.extname(item).toLowerCase();
            if (['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(ext)) {
              mediaList.push({
                id: `asset_${item}`,
                name: item,
                filename: item,
                url: `/assets/${item}`,
                relative_url: `/assets/${item}`,
                size: st.size,
                created_at: st.mtime.toISOString(),
                source: 'preset_banners'
              });
            }
          }
        }

        const gamesDir = path.join(frontendAssetsDir, 'games');
        if (fs.existsSync(gamesDir)) {
          const gameFiles = fs.readdirSync(gamesDir);
          for (const gf of gameFiles) {
            const fullGf = path.join(gamesDir, gf);
            const st = fs.statSync(fullGf);
            if (st.isFile()) {
              mediaList.push({
                id: `game_${gf}`,
                name: `Game: ${gf}`,
                filename: gf,
                url: `/assets/games/${gf}`,
                relative_url: `/assets/games/${gf}`,
                size: st.size,
                created_at: st.mtime.toISOString(),
                source: 'game_icons'
              });
            }
          }
        }
      } catch (err) {
        logger.warn('Could not scan frontend assets:', err.message);
      }
    }

    // Sort newest first
    mediaList.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    return res.status(200).json({
      success: true,
      message: 'Media gallery retrieved successfully',
      data: {
        total: mediaList.length,
        images: mediaList
      }
    });
  } catch (err) {
    logger.error('Error fetching gallery images:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to retrieve media gallery',
      error: err.message
    });
  }
};

/**
 * Delete uploaded image (from Supabase Storage and/or local disk)
 */
export const deleteUploadedImage = async (req, res) => {
  try {
    const { filename } = req.params;

    // Strict path traversal prevention: reject invalid filenames
    if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
      return res.status(400).json({
        success: false,
        message: 'Security alert: directory traversal detected or invalid filename',
        error: 'TRAVERSAL_DETECTED'
      });
    }

    const safeFilename = path.basename(filename);
    const filePath = path.join(UPLOADS_DIR, safeFilename);
    let deleted = false;

    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      deleted = true;
    }

    if (isUsingLiveSupabase()) {
      try {
        const supabase = getSupabase();
        const { error: rmErr } = await supabase.storage
          .from(SUPABASE_BUCKET)
          .remove([safeFilename]);
        if (!rmErr) deleted = true;
      } catch (err) {
        logger.warn('Supabase storage delete warning:', err.message);
      }
    }

    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Image not found in uploads directory',
        error: 'FILE_NOT_FOUND'
      });
    }

    logger.info(`Deleted image: ${safeFilename}`);

    return res.status(200).json({
      success: true,
      message: `Image '${safeFilename}' deleted successfully`
    });
  } catch (err) {
    logger.error('Error deleting image:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to delete image',
      error: err.message
    });
  }
};
