const jwt = require('jsonwebtoken');
const { env } = require('../config/env');
const assistantIntegration = require('../integrations/assistant');
const safetyIntegration = require('../integrations/safety');
const { JWT_SECRET } = require('./authController');

const MAX_MESSAGE_LENGTH = 1000;
const MAX_HISTORY_ENTRIES = 20;
const MAX_HISTORY_TEXT_LENGTH = 2000;
const MAX_TOTAL_CONTEXT_CHARS = 10000;

function isPersonalBookingQuery(text) {
  if (!text || typeof text !== 'string') return false;
  const lower = text.toLowerCase();
  return (
    /(meri|mera|mere|my|apni|hamari|humari)\s+.*(booking|bookings|pass|ticket)/i.test(lower) ||
    /(booking|bookings|pass|ticket)\s+.*(meri|mera|mere|my|dikhao|batao|check|valid|active|status|hai|h)/i.test(lower) ||
    /(meri|mera|mere|apni|hamari)\s+(kon|kaun|kya|kab|kahan)\s+.*(booking|bookings|pass)/i.test(lower) ||
    /\b(kon|kaun|kya)\s+.*(booking|bookings|pass)\s+.*(meri|mera|mere)/i.test(lower) ||
    lower.includes('meri booking') ||
    lower.includes('my booking') ||
    lower.includes('apni booking') ||
    lower.includes('hamari booking') ||
    lower.includes('booking status') ||
    lower.includes('mera pass') ||
    lower.includes('mera darshan pass') ||
    lower.includes('show my booking') ||
    lower.includes('check my booking')
  );
}

function validateChatInput(body) {
  if (!body || typeof body !== 'object') {
    return { error: 'Request body must be a JSON object.' };
  }

  const { message, history } = body;

  if (typeof message !== 'string' || message.trim().length === 0) {
    return { error: 'Message is required and must be a non-empty string.' };
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    return { error: `Message exceeds maximum allowed length of ${MAX_MESSAGE_LENGTH} characters.` };
  }

  let sanitizedHistory = [];
  if (history !== undefined && history !== null) {
    if (!Array.isArray(history)) {
      return { error: 'History must be an array.' };
    }

    if (history.length > MAX_HISTORY_ENTRIES) {
      return { error: `History exceeds maximum limit of ${MAX_HISTORY_ENTRIES} entries.` };
    }

    let totalChars = 0;
    for (let i = 0; i < history.length; i++) {
      const entry = history[i];
      if (!Array.isArray(entry) || entry.length !== 2) {
        return { error: `History entry at index ${i} must be a [role, content] pair.` };
      }

      const [role, text] = entry;
      if (role !== 'user' && role !== 'assistant') {
        return { error: `Invalid history role "${role}" at index ${i}. Only "user" and "assistant" roles are permitted.` };
      }

      if (typeof text !== 'string') {
        return { error: `History text at index ${i} must be a string.` };
      }

      if (text.length > MAX_HISTORY_TEXT_LENGTH) {
        return { error: `History entry at index ${i} exceeds maximum length of ${MAX_HISTORY_TEXT_LENGTH} characters.` };
      }

      totalChars += text.length;
    }

    if (totalChars > MAX_TOTAL_CONTEXT_CHARS) {
      return { error: `Total conversation context exceeds limit of ${MAX_TOTAL_CONTEXT_CHARS} characters.` };
    }

    sanitizedHistory = history;
  }

  return { valid: true, cleanMessage: message.trim(), sanitizedHistory };
}

async function handleChat(req, res) {
  try {
    const validation = validateChatInput(req.body);
    if (validation.error) {
      return res.status(400).json({ error: validation.error });
    }

    const { cleanMessage, sanitizedHistory } = validation;

    const context = {
      user: null,
      familyCode: null,
      authError: null
    };

    let token = req.cookies?.accessToken;
    const authHeader = req.headers.authorization;
    if (!token && authHeader && typeof authHeader === 'string') {
      if (authHeader.startsWith('Bearer ')) {
        token = authHeader.slice(7).trim();
      } else {
        context.authError = 'MalformedAuthorizationHeader';
      }
    }

    if (token) {
      try {
        const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET);
        context.user = decoded;
        context.familyCode = decoded.familyCode || null;
      } catch (err) {
        try {
          const decoded = jwt.verify(token, JWT_SECRET);
          context.user = decoded;
          context.familyCode = decoded.familyCode || null;
        } catch (err2) {
          context.authError = err2.name || 'InvalidToken';
        }
      }
    }

    // If caller provided an invalid/expired token and asks a personal booking question,
    // reject with a 401 authentication error instead of silently treating as anonymous.
    if (context.authError && isPersonalBookingQuery(cleanMessage)) {
      return res.status(401).json({
        error: 'Aapka authentication token expire ya invalid ho chuka hai. Kripya apni booking dekhne ke liye punah login karein.',
        authError: context.authError
      });
    }

    const result = await assistantIntegration.fetch({
      message: cleanMessage,
      history: sanitizedHistory,
      user: context.user
    });

    const reply = result.response || result.reply || 'Maaf kijiye, sahayak pratikriya dene me asamarth hai.';

    const updatedHistory = [
      ...sanitizedHistory,
      ['user', cleanMessage],
      ['assistant', reply]
    ];

    return res.json({
      reply,
      history: updatedHistory,
      grounded: !!result.grounded,
      safe: result.safe !== false,
      data: result.data || null,
      provider: result.provider || (result.safe === false ? 'safety_filter' : 'gemini')
    });

  } catch (err) {
    console.error('[assistantController.handleChat] Unhandled error:', err.message);
    return res.status(500).json({
      error: 'Sahayak se connect karne me dikkat aayi. Kripya thodi der baad punah prayas karein.'
    });
  }
}

module.exports = {
  handleChat,
  validateChatInput,
  isPersonalBookingQuery
};
