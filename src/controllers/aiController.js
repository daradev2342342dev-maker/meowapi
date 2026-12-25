import { aiService } from '../services/aiService.js';
import { logger } from '../utils/logger.js';

/**
 * Generate game details, account fields, description, and packages via AI
 */
export const generateGameInfo = async (req, res, next) => {
  try {
    const { query, includePackages = true, language = 'en', style } = req.body;
    if (!query) {
      return res.status(400).json({
        success: false,
        message: 'Query is required (e.g. game title or product name)',
        error: 'MISSING_QUERY'
      });
    }

    const result = await aiService.generateGame({ query, includePackages, language, style });
    return res.status(200).json(result);
  } catch (error) {
    logger.error('Error in generateGameInfo controller:', error);
    next(error);
  }
};

/**
 * Generate an AI Image (Logo, Banner, Poster, Package)
 */
export const generateImage = async (req, res, next) => {
  try {
    const { prompt, type = 'logo', style = 'cinematic 3d', width, height } = req.body;
    if (!prompt) {
      return res.status(400).json({
        success: false,
        message: 'Prompt is required for image generation',
        error: 'MISSING_PROMPT'
      });
    }

    const result = await aiService.generateImage({ prompt, type, style, width, height });
    return res.status(200).json(result);
  } catch (error) {
    logger.error('Error in generateImage controller:', error);
    next(error);
  }
};

/**
 * One-click atomic create game + diamond packages to Supabase / DB
 */
export const oneClickCreateGame = async (req, res, next) => {
  try {
    const { game, packages } = req.body;
    if (!game || !game.name) {
      return res.status(400).json({
        success: false,
        message: 'Game name and details are required',
        error: 'MISSING_GAME_DATA'
      });
    }

    const result = await aiService.oneClickCreate({
      game,
      packages: packages || [],
      adminUser: req.user
    });

    return res.status(201).json({
      success: true,
      message: `Game "${result.game.name}" and ${result.packages.length} packages successfully published to live store!`,
      data: result
    });
  } catch (error) {
    logger.error('Error in oneClickCreateGame controller:', error);
    next(error);
  }
};

/**
 * Natural Language AI Admin Copilot Chat Endpoint
 */
export const processAdminChat = async (req, res, next) => {
  try {
    const { prompt } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, message: 'Prompt required' });
    }

    const result = await aiService.processAdminPrompt({ prompt, adminUser: req.user });
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    logger.error('Error in processAdminChat controller:', error);
    next(error);
  }
};

/**
 * AI Real-Time Business & Revenue Analytics Report
 */
export const getLiveAnalytics = async (req, res, next) => {
  try {
    const report = await aiService.generateLiveAnalyticsReport();
    return res.status(200).json(report);
  } catch (error) {
    logger.error('Error in getLiveAnalytics controller:', error);
    next(error);
  }
};

/**
 * AI Smart Coupon Creator
 */
export const createSmartCoupon = async (req, res, next) => {
  try {
    const { code, discountPercent, discountAmount, maxUses, minSpend } = req.body;
    const result = await aiService.generateSmartCoupon({
      code,
      discountPercent,
      discountAmount,
      maxUses,
      minSpend,
      adminUser: req.user
    });
    return res.status(201).json(result);
  } catch (error) {
    logger.error('Error in createSmartCoupon controller:', error);
    next(error);
  }
};

/**
 * AI System Diagnostics
 */
export const getSystemDiagnostics = async (req, res, next) => {
  try {
    const result = await aiService.runSystemDiagnostic();
    return res.status(200).json(result);
  } catch (error) {
    logger.error('Error in getSystemDiagnostics controller:', error);
    next(error);
  }
};

/**
 * AI Customer Storefront Chat Assistant (Public Endpoint)
 */
export const processCustomerChat = async (req, res, next) => {
  try {
    const { prompt, language } = req.body;
    if (!prompt) {
      return res.status(400).json({ success: false, message: 'Prompt is required' });
    }

    const result = await aiService.processCustomerPrompt({ prompt, language });
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    logger.error('Error in processCustomerChat controller:', error);
    next(error);
  }
};


