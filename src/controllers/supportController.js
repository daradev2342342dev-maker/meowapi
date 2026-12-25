import { randomUUID } from 'node:crypto';
import { db, getSupabase, isUsingLiveSupabase } from '../config/supabase.js';
import { telegramService } from '../services/telegramService.js';

export const createTicket = async (req, res, next) => {
  try {
    const { name, email, orderId, subject, message } = req.body;
    const ticketId = `TCK-${Date.now().toString().slice(-6)}`;

    const newTicket = {
      id: randomUUID(),
      ticket_id: ticketId,
      user_id: req.user ? req.user.id : null,
      customer_name: name || (req.user ? req.user.full_name : 'Customer'),
      customer_email: email || (req.user ? req.user.email : ''),
      order_id: orderId || null,
      subject,
      message,
      status: 'open',
      priority: 'medium',
      replies: [],
      created_at: new Date().toISOString()
    };

    // Dispatch Telegram Alert to Admin
    try {
      telegramService.sendSupportNotification({
        name: newTicket.customer_name,
        email: newTicket.customer_email,
        subject: newTicket.subject,
        message: newTicket.message
      });
    } catch (e) {}

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('support_tickets').insert(newTicket).select().single();
      if (error) throw error;
      return res.status(201).json({ success: true, message: 'Ticket submitted', data: { ticket: data } });
    }

    db.support_tickets.unshift(newTicket);
    return res.status(201).json({ success: true, message: 'Ticket submitted', data: { ticket: newTicket } });
  } catch (error) {
    next(error);
  }
};

export const getUserTickets = async (req, res, next) => {
  try {
    const email = req.user.email;
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from('support_tickets')
        .select('*')
        .eq('customer_email', email)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json({ success: true, data: { tickets: data } });
    }

    const tickets = db.support_tickets.filter(t => t.customer_email === email);
    return res.status(200).json({ success: true, data: { tickets } });
  } catch (error) {
    next(error);
  }
};

export const adminGetTickets = async (req, res, next) => {
  try {
    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.from('support_tickets').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json({ success: true, data: { tickets: data } });
    }
    return res.status(200).json({ success: true, data: { tickets: db.support_tickets } });
  } catch (error) {
    next(error);
  }
};

export const adminReplyTicket = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { replyText, status } = req.body;

    const replyObj = {
      id: `rep-${Date.now()}`,
      author: req.user.username || 'Support Team',
      role: 'admin',
      message: replyText,
      created_at: new Date().toISOString()
    };

    if (isUsingLiveSupabase()) {
      const supabase = getSupabase();
      const { data: ticket } = await supabase.from('support_tickets').select('replies').eq('id', id).single();
      const updatedReplies = [...(ticket?.replies || []), replyObj];
      await supabase
        .from('support_tickets')
        .update({
          replies: updatedReplies,
          status: status || 'resolved',
          updated_at: new Date().toISOString()
        })
        .eq('id', id);
    } else {
      const ticket = db.support_tickets.find(t => t.id === id);
      if (ticket) {
        ticket.replies = ticket.replies || [];
        ticket.replies.push(replyObj);
        if (status) ticket.status = status;
        ticket.updated_at = new Date().toISOString();
      }
    }

    return res.status(200).json({ success: true, message: 'Reply posted successfully' });
  } catch (error) {
    next(error);
  }
};
