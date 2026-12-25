import nodemailer from 'nodemailer';
import { logger } from '../utils/logger.js';

class EmailService {
  constructor() {
    this.transporter = null;
    this.initTransporter();
  }

  initTransporter() {
    const smtpHost = process.env.SMTP_HOST || process.env.GMAIL_SMTP_HOST || 'smtp.gmail.com';
    const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
    const smtpUser = process.env.SMTP_USER || process.env.GMAIL_USER || process.env.EMAIL_USER;
    const smtpPass = process.env.SMTP_PASS || process.env.GMAIL_PASS || process.env.EMAIL_PASS;

    if (smtpUser && smtpPass) {
      try {
        this.transporter = nodemailer.createTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: {
            user: smtpUser,
            pass: smtpPass
          }
        });
        logger.info('Nodemailer SMTP Transporter initialized successfully for user:', { user: smtpUser });
      } catch (err) {
        logger.warn('Failed to initialize Nodemailer SMTP transporter:', err);
      }
    } else {
      logger.info('No SMTP credentials in .env. EmailService running in simulated active mode (full HTML preview logged).');
    }
  }

  async sendMail({ to, subject, html, text }) {
    const fromAddress = process.env.SMTP_FROM || process.env.GMAIL_USER || 'DaraTopup Support <support@daratopup.com>';
    const recipient = to || 'genzoffical@gmail.com';

    if (this.transporter) {
      try {
        const info = await this.transporter.sendMail({
          from: fromAddress,
          to: recipient,
          subject,
          text: text || subject,
          html
        });
        logger.info('Email sent successfully via SMTP to recipient', { recipient, messageId: info.messageId });
        return { success: true, messageId: info.messageId };
      } catch (err) {
        logger.error('Error sending email via SMTP:', err);
      }
    }

    // Fallback simulation log
    logger.info(`[GMAIL NOTIFICATION] Simulated sending email to ${recipient} | Subject: "${subject}"`);
    return { success: true, simulated: true, recipient };
  }

  /**
   * 1. Send Order Receipt & Confirmation to Customer Gmail
   */
  async sendOrderConfirmation(order) {
    if (!order || !order.customer_email) return;

    const email = order.customer_email;
    const subject = `⚡ [DaraTopup] Order Confirmed: #${order.order_id} - ${order.game_name || 'Game Top-Up'}`;
    
    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0f19; color: #f1f5f9; margin: 0; padding: 24px; }
          .container { max-width: 580px; margin: 0 auto; background: #111827; border-radius: 16px; border: 1px solid #1e293b; overflow: hidden; }
          .header { background: linear-gradient(135deg, #06b6d4, #3b82f6, #8b5cf6); padding: 28px 24px; text-align: center; }
          .header h1 { margin: 0; font-size: 24px; color: #030712; font-weight: 900; letter-spacing: -0.5px; }
          .header p { margin: 4px 0 0 0; font-size: 13px; color: #0f172a; font-weight: 700; }
          .body { padding: 28px 24px; }
          .badge { display: inline-block; padding: 4px 12px; border-radius: 9999px; font-size: 11px; font-weight: 800; text-transform: uppercase; background: #06b6d4; color: #020617; }
          .card { background: #0b0f19; border: 1px solid #1e293b; border-radius: 12px; padding: 18px; margin: 18px 0; }
          .row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #1e293b; font-size: 13px; }
          .row:last-child { border-bottom: none; }
          .label { color: #94a3b8; font-weight: 600; }
          .value { color: #f8fafc; font-weight: 700; text-align: right; }
          .total-row { padding-top: 12px; font-size: 16px; color: #38bdf8; font-weight: 900; display: flex; justify-content: space-between; }
          .button { display: block; text-align: center; background: linear-gradient(135deg, #06b6d4, #3b82f6); color: #020617; font-weight: 800; font-size: 14px; text-decoration: none; padding: 14px 20px; border-radius: 12px; margin-top: 24px; }
          .footer { text-align: center; padding: 20px; font-size: 11px; color: #64748b; border-top: 1px solid #1e293b; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>DaraTopup Official</h1>
            <p>Instant E-Commerce Reload & Top-Up Receipt</p>
          </div>
          <div class="body">
            <span class="badge">Order Confirmed</span>
            <h2 style="font-size: 18px; color: #fff; margin: 12px 0 6px 0;">Thank you for your order!</h2>
            <p style="font-size: 13px; color: #94a3b8; margin: 0 0 16px 0;">
              Your order has been recorded and is processing for automated fulfillment.
            </p>

            <div class="card">
              <div class="row">
                <span class="label">Order ID:</span>
                <span class="value" style="font-family: monospace; color: #38bdf8;">${order.order_id}</span>
              </div>
              <div class="row">
                <span class="label">Game Product:</span>
                <span class="value">${order.game_name || 'Game Reload'}</span>
              </div>
              <div class="row">
                <span class="label">Package:</span>
                <span class="value">${order.package_name || 'Diamonds'}</span>
              </div>
              <div class="row">
                <span class="label">Player ID / Account:</span>
                <span class="value">${order.player_id}${order.server_id ? ` (Zone: ${order.server_id})` : ''}</span>
              </div>
              <div class="row">
                <span class="label">Payment Method:</span>
                <span class="value" style="text-transform: uppercase;">${order.payment_method || 'CutLuy KHQR'}</span>
              </div>
              <div class="total-row">
                <span>Total Amount:</span>
                <span>$${Number(order.total || 0).toFixed(2)} USD</span>
              </div>
            </div>

            <p style="font-size: 12px; color: #94a3b8;">
              Your items will be dispatched to your game account immediately upon payment verification.
            </p>

            <a href="http://localhost:5173/order/${order.order_id}" class="button">
              View Live Order Status & Tracking
            </a>
          </div>
          <div class="footer">
            © 2026 DaraTopup Inc. Automated Game Reload & Payment Gateway. All rights reserved.
          </div>
        </div>
      </body>
      </html>
    `;

    return this.sendMail({ to: email, subject, html });
  }

  /**
   * 2. Send Delivery Success & Voucher Code Email
   */
  async sendDeliverySuccess(order) {
    if (!order || !order.customer_email) return;

    const email = order.customer_email;
    const subject = `🚀 [DaraTopup] Top-Up Delivered: Order #${order.order_id}`;

    let deliveredSection = '';
    if (order.delivered_items && order.delivered_items.length > 0) {
      deliveredSection = order.delivered_items.map(item => {
        if (typeof item === 'string' || item.type === 'digital_code' || item.voucher_code) {
          return `
            <div style="background: #020617; border: 1px dashed #06b6d4; padding: 12px; border-radius: 8px; margin: 8px 0; font-family: monospace; font-size: 14px; color: #38bdf8; text-align: center; font-weight: 800;">
              REDEEM CODE: ${typeof item === 'string' ? item : item.voucher_code || item.code}
            </div>
          `;
        }
        return `
          <div style="font-size: 12px; color: #10b981; font-weight: 700; margin: 4px 0;">
            ✓ Delivered directly to account: ${order.player_id}
          </div>
        `;
      }).join('');
    }

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #0b0f19; color: #f1f5f9; margin: 0; padding: 24px; }
          .container { max-width: 580px; margin: 0 auto; background: #111827; border-radius: 16px; border: 1px solid #10b981; overflow: hidden; }
          .header { background: linear-gradient(135deg, #10b981, #06b6d4); padding: 28px 24px; text-align: center; }
          .header h1 { margin: 0; font-size: 24px; color: #020617; font-weight: 900; }
          .body { padding: 28px 24px; }
          .badge { display: inline-block; padding: 4px 12px; border-radius: 9999px; font-size: 11px; font-weight: 800; text-transform: uppercase; background: #10b981; color: #020617; }
          .card { background: #0b0f19; border: 1px solid #1e293b; border-radius: 12px; padding: 18px; margin: 18px 0; }
          .footer { text-align: center; padding: 20px; font-size: 11px; color: #64748b; border-top: 1px solid #1e293b; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Top-Up Delivered! 🎮</h1>
          </div>
          <div class="body">
            <span class="badge">COMPLETED & DELIVERED</span>
            <h2 style="font-size: 18px; color: #fff; margin: 12px 0 6px 0;">Your Diamonds / Credits Are Ready!</h2>
            <p style="font-size: 13px; color: #94a3b8; margin: 0 0 16px 0;">
              Your order <strong>#${order.order_id}</strong> for <strong>${order.game_name || 'Game'}</strong> (${order.package_name}) has been fulfilled.
            </p>

            <div class="card">
              <div style="font-size: 13px; color: #94a3b8; margin-bottom: 8px;">
                <strong>Delivery Details:</strong>
              </div>
              ${deliveredSection || `<div style="color: #10b981; font-weight: bold;">Direct in-game reload confirmed for Player ID: ${order.player_id}</div>`}
              <div style="font-size: 12px; color: #64748b; margin-top: 10px;">
                Notes: ${order.delivery_notes || 'Instant server fulfillment'}
              </div>
            </div>

            <p style="font-size: 12px; color: #94a3b8;">
              Thank you for choosing DaraTopup! Enjoy your game.
            </p>
          </div>
          <div class="footer">
            © 2026 DaraTopup Inc. 24/7 Automated Top-Up Service.
          </div>
        </div>
      </body>
      </html>
    `;

    return this.sendMail({ to: email, subject, html });
  }

  /**
   * 3. Send User Welcome Email
   */
  async sendWelcomeEmail(user) {
    if (!user || !user.email) return;

    const subject = `🎉 Welcome to DaraTopup, ${user.username || 'Gamer'}!`;
    const html = `
      <div style="background: #0b0f19; color: #f1f5f9; padding: 24px; font-family: sans-serif; border-radius: 12px;">
        <h2 style="color: #06b6d4;">Welcome to DaraTopup! 🎮</h2>
        <p>Your account has been created successfully.</p>
        <p>You can now top up diamonds for Mobile Legends, Free Fire, PUBG, Roblox, and 100+ games at the best prices.</p>
        <p style="color: #94a3b8; font-size: 12px;">Happy Gaming,<br>DaraTopup Team</p>
      </div>
    `;

    return this.sendMail({ to: user.email, subject, html });
  }
}

export const emailService = new EmailService();
