import express from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  uploadGameImage,
  uploadSingleImage,
  uploadMultipleImages,
  uploadBase64Image,
  getGalleryImages,
  deleteUploadedImage
} from '../controllers/uploadController.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Ensure uploads folder exists (always backend/uploads regardless of cwd)
const UPLOADS_DIR = path.resolve(__dirname, '../../uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

// Configure Multer Storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    const baseName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30);
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `${baseName}-${uniqueSuffix}${ext}`);
  }
});

// File filter for images only
const fileFilter = (req, file, cb) => {
  const allowedMimes = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'image/avif'
  ];

  if (allowedMimes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`Unsupported file type: ${file.mimetype}. Only image files are allowed.`), false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit
  }
});

// Game artwork is decoded before it reaches disk or public storage.
const gameImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 1 }
});
router.post('/game-image', requireAuth, requireAdmin, gameImage.single('image'), uploadGameImage);

// Routes
// 1. Single image upload: POST /api/upload
router.post('/', requireAuth, upload.single('image'), uploadSingleImage);

// 2. Single image upload with field name 'file': POST /api/upload/file
router.post('/file', requireAuth, upload.single('file'), uploadSingleImage);

// 3. Multiple images upload: POST /api/upload/multiple
router.post('/multiple', requireAuth, upload.array('images', 12), uploadMultipleImages);

// 4. Base64 data URI upload: POST /api/upload/base64
router.post('/base64', requireAuth, uploadBase64Image);

// 5. Gallery listing of all media: GET /api/upload/gallery
router.get('/gallery', requireAuth, getGalleryImages);

// 6. Delete uploaded file: DELETE /api/upload/:filename
router.delete('/:filename', requireAuth, requireAdmin, deleteUploadedImage);

// Multer & upload error handler
router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'File size exceeds the 10MB limit.'
        : `Upload error: ${err.message}`;
    return res.status(400).json({ success: false, message, error: err.code });
  }
  if (err) {
    return res.status(400).json({
      success: false,
      message: err.message || 'Invalid file upload',
      error: 'UPLOAD_ERROR'
    });
  }
  next();
});

export default router;
