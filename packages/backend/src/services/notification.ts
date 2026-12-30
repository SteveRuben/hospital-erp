import nodemailer from 'nodemailer';
import { prisma } from '../config/db.js';

/** +237690001234 → ***1234, aline@example.org → a***@example.org */
export const maskContact = (c: string): string => {
  const at = c.indexOf('@');
  if (at > 0) return `${c[0]}***${c.slice(at)}`;
  return `***${c.slice(-4)}`;
};

// SMS provider interface — plug any provider (Twilio, Africa's Talking, etc.)
interface SmsResult { success: boolean; messageId?: string; error?: string }

export const sendSms = async (to: string, message: string): Promise<SmsResult> => {
  const provider = process.env.SMS_PROVIDER || 'log';
  const apiKey = process.env.SMS_API_KEY;
  const apiUrl = process.env.SMS_API_URL;
  const senderId = process.env.SMS_SENDER_ID || 'HospitalERP';

  if (provider === 'log' || !apiKey) {
    // Outside production the message is printed so it can be read in dev.
    // In production nothing was sent: say so, and never print the content
    // (portal codes, patient names, results).
    if (process.env.NODE_ENV === 'production') {
      console.error(`[SMS] no SMS provider configured (SMS_PROVIDER / SMS_API_KEY): message to ${maskContact(to)} not sent`);
      return { success: false, error: 'SMS non configuré' };
    }
    console.log(`[SMS] To: ${to} | Message: ${message}`);
    return { success: true, messageId: 'log-' + Date.now() };
  }

  try {
    // Generic HTTP SMS API (works with Africa's Talking, Twilio, etc.)
    const response = await fetch(apiUrl!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({ to, message, from: senderId }),
    });
    
    if (!response.ok) throw new Error(`SMS API error: ${response.status}`);
    const data = await response.json() as { messageId?: string };
    return { success: true, messageId: data.messageId };
  } catch (err) {
    console.error('[SMS] Failed:', (err as Error).message);
    return { success: false, error: (err as Error).message };
  }
};

// Email transporter
const getMailTransporter = () => {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
};

export const sendEmail = async (to: string, subject: string, html: string): Promise<{ success: boolean; error?: string }> => {
  if (!process.env.SMTP_USER) {
    if (process.env.NODE_ENV === 'production') {
      console.error(`[EMAIL] no SMTP configured (SMTP_USER): message to ${maskContact(to)} not sent`);
      return { success: false, error: 'Email non configuré' };
    }
    console.log(`[EMAIL] To: ${to} | Subject: ${subject}`);
    return { success: true };
  }

  try {
    const transporter = getMailTransporter();
    await transporter.sendMail({
      from: `"Hospital ERP" <${process.env.SMTP_USER}>`,
      to,
      subject,
      html,
    });
    return { success: true };
  } catch (err) {
    console.error('[EMAIL] Failed:', (err as Error).message);
    return { success: false, error: (err as Error).message };
  }
};

// Main notification function: SMS first, email fallback
export const sendNotification = async (
  patientId: number,
  subject: string,
  message: string,
  htmlMessage?: string
): Promise<{ channel: string; success: boolean; error?: string }> => {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: { telephone: true, email: true, nom: true, prenom: true },
  });
  if (!patient) return { channel: 'none', success: false, error: 'Patient non trouvé' };
  const fullMessage = `${patient.prenom} ${patient.nom}, ${message}`;

  // Try SMS first
  if (patient.telephone) {
    const smsResult = await sendSms(patient.telephone, fullMessage);
    if (smsResult.success) {
      await logNotification(patientId, 'sms', subject, message, true);
      return { channel: 'sms', success: true };
    }
  }

  // Fallback to email
  if (patient.email) {
    const html = htmlMessage || `<p>Bonjour ${patient.prenom} ${patient.nom},</p><p>${message}</p><p>— Hospital ERP</p>`;
    const emailResult = await sendEmail(patient.email, subject, html);
    if (emailResult.success) {
      await logNotification(patientId, 'email', subject, message, true);
      return { channel: 'email', success: true };
    }
    return { channel: 'email', success: false, error: emailResult.error };
  }

  await logNotification(patientId, 'none', subject, message, false);
  return { channel: 'none', success: false, error: 'Aucun contact disponible (ni téléphone ni email)' };
};

const logNotification = async (patientId: number, channel: string, subject: string, message: string, success: boolean) => {
  try {
    await prisma.notificationLog.create({
      data: { patientId, channel, subject, message, success },
    });
  } catch (err) {
    console.error('[NOTIFICATION LOG] Failed:', err);
  }
};

export default { sendNotification, sendSms, sendEmail };