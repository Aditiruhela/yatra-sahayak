import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ROUTES } from '../constants/appConfig';
import { QUICK_ASSISTANT_PROMPTS } from '../data/helpData';
import { assistantService } from '../services/assistantService';
import PageContainer from '../components/layout/PageContainer';

function renderInlineMarkdown(text) {
  if (!text) return null;
  const tokens = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(text.substring(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      tokens.push(<strong key={`b-${match.index}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      tokens.push(<code key={`c-${match.index}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      tokens.push(<em key={`i-${match.index}`}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('[') && token.includes('](') && token.endsWith(')')) {
      const linkMatch = token.match(/\[([^\]]+)\]\(([^)]+)\)/);
      if (linkMatch) {
        tokens.push(
          <a
            key={`a-${match.index}`}
            href={linkMatch[2]}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--marigold)', textDecoration: 'underline' }}
          >
            {linkMatch[1]}
          </a>
        );
      }
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    tokens.push(text.substring(lastIndex));
  }
  return tokens;
}

function SafeMarkdown({ content }) {
  if (!content) return null;
  const lines = content.split('\n');
  const elements = [];
  let currentList = null;
  let currentListType = null;

  const flushList = () => {
    if (!currentList || currentList.length === 0) return;
    const ListTag = currentListType === 'ol' ? 'ol' : 'ul';
    elements.push(
      <ListTag key={`list-${elements.length}`}>
        {currentList.map((item, idx) => (
          <li key={idx}>{renderInlineMarkdown(item)}</li>
        ))}
      </ListTag>
    );
    currentList = null;
    currentListType = null;
  };

  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      return;
    }

    const ulMatch = trimmed.match(/^([*\-•])\s+(.*)$/);
    if (ulMatch) {
      if (currentListType !== 'ul') {
        flushList();
        currentList = [];
        currentListType = 'ul';
      }
      currentList.push(ulMatch[2]);
      return;
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.*)$/);
    if (olMatch) {
      if (currentListType !== 'ol') {
        flushList();
        currentList = [];
        currentListType = 'ol';
      }
      currentList.push(olMatch[1]);
      return;
    }

    flushList();
    elements.push(<p key={`p-${idx}`}>{renderInlineMarkdown(trimmed)}</p>);
  });

  flushList();
  return <>{elements}</>;
}

const INITIAL_GREETING = {
  id: 'init-greeting',
  role: 'assistant',
  text:
    'Radhe Radhe! Main Shri Krishna Janmabhoomi Yatra Sahayak hoon.\n\n' +
    'Main aapki mandir darshan timings, slot availability, bheed ka anuman, mausam ya parivar booking status check karne me sahayata kar sakta hoon. Aap apna sawaal Hindi, English ya Hinglish me pooch sakte hain.'
};

export default function AssistantPage({ authUser, onNavigate, embedded = false }) {
  const [messages, setMessages] = useState([INITIAL_GREETING]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);

  const chatWindowRef = useRef(null);
  const abortControllerRef = useRef(null);
  const isNearBottomRef = useRef(true);

  const handleScroll = useCallback(() => {
    const el = chatWindowRef.current;
    if (!el) return;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
  }, []);

  useEffect(() => {
    if (isNearBottomRef.current) {
      const el = chatWindowRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [messages, loading]);

  useEffect(() => {
    if (abortControllerRef.current) abortControllerRef.current.abort();
    setMessages([INITIAL_GREETING]);
    setInputText('');
    setLoading(false);
  }, [authUser?.token, authUser?.userId]);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, []);

  const handleStartNewChat = () => {
    if (abortControllerRef.current) abortControllerRef.current.abort();
    setMessages([INITIAL_GREETING]);
    setInputText('');
    setLoading(false);
  };

  const sendMessage = async (textOverride) => {
    const query = (textOverride ?? inputText).trim();
    if (!query || loading) return;

    if (abortControllerRef.current) abortControllerRef.current.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    const userMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: query
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInputText('');
    setLoading(true);
    isNearBottomRef.current = true;

    try {
      const history = nextMessages
        .slice(-10)
        .filter(m => m.id !== userMsg.id && (m.role === 'user' || m.role === 'assistant'))
        .map(m => [m.role, m.text]);

      const data = await assistantService.sendMessage(query, history, controller.signal);
      setMessages(prev => [
        ...prev,
        { id: `a-${Date.now()}`, role: 'assistant', text: data.reply }
      ]);
    } catch (err) {
      if (err.name === 'AbortError') return;
      setMessages(prev => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: 'Kshama karein, is samay Sahayak se sampark nahi ho pa raha hai. Kripya punah prayas karein.'
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const chatBody = (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <h2 style={{ margin: 0, fontSize: '1.22rem' }}>Yatra Sahayak AI Chat</h2>
        <button type="button" onClick={handleStartNewChat} className="btn-secondary">
          New Chat
        </button>
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
        {QUICK_ASSISTANT_PROMPTS.map(prompt => (
          <button
            key={prompt}
            type="button"
            className="btn-secondary"
            style={{ fontSize: '0.8rem', borderRadius: '999px', padding: '5px 11px' }}
            disabled={loading}
            onClick={() => sendMessage(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>

      <div
        className="chatWindow"
        ref={chatWindowRef}
        onScroll={handleScroll}
        role="log"
        aria-label="Sahayak conversation messages"
      >
        {messages.map(msg => {
          const isAssistant = msg.role === 'assistant';
          const hasBookingOffer =
            isAssistant &&
            !msg.text.includes('Family Code') &&
            !msg.text.includes('sign in') &&
            !msg.text.includes('Sign In') &&
            !msg.text.includes('Forbidden') &&
            (msg.text.includes('seats uplabdh') ||
              msg.text.includes('available slots') ||
              msg.text.includes('Book Darshan'));

          return (
            <div key={msg.id} className={`chatBubble ${msg.role}`}>
              {isAssistant ? (
                <div>
                  <SafeMarkdown content={msg.text} />
                  {hasBookingOffer && onNavigate && (
                    <div style={{ marginTop: '10px', paddingTop: '8px', borderTop: '1px dashed var(--gold-200)' }}>
                      <button
                        type="button"
                        className="btn btn-gold"
                        style={{ padding: '7px 14px', fontSize: '0.84rem' }}
                        onClick={() => onNavigate(ROUTES.BOOK)}
                      >
                        Book Darshan Slot →
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <span>{msg.text}</span>
              )}
            </div>
          );
        })}

        {loading && (
          <div className="chatBubble assistant typing" aria-live="polite">
            Sahayak jankari nikal raha hai...
          </div>
        )}
      </div>

      <form
        className="chatForm"
        onSubmit={e => {
          e.preventDefault();
          sendMessage();
        }}
      >
        <textarea
          rows={2}
          placeholder="Apna sawaal likhein... (e.g. Kal 4 logon ke liye morning slots?)"
          value={inputText}
          onChange={e => setInputText(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={loading}
        />
        <button type="submit" className="btn-primary" disabled={loading || !inputText.trim()}>
          Send
        </button>
      </form>
    </div>
  );

  if (embedded) return chatBody;

  return (
    <PageContainer
      title="Yatra Sahayak AI"
      intro="Live darshan slots, crowd predictions, mandir timings, and personal booking support."
      width="medium"
    >
      <div className="panel">{chatBody}</div>
    </PageContainer>
  );
}
