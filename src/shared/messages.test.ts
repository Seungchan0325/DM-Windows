import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  appendLatest,
  continuesSender,
  InboxNotificationDetector,
  overlapsHistory,
  prependHistory,
  receiptMarker,
} from './messages';
import type { Conversation, Message } from './types';

function msg(overrides: Partial<Message> & { id: string }): Message {
  return {
    itemID: null,
    body: '',
    attachments: [],
    readers: [],
    seen: false,
    author: 'alice',
    senderKey: null,
    avatarURL: null,
    outgoing: false,
    historyOffset: 0,
    reactions: [],
    delivery: null,
    quote: null,
    ...overrides,
  };
}

function conv(overrides: Partial<Conversation> & { id: string }): Conversation {
  return {
    threadID: null,
    name: 'Alice',
    preview: 'Hello',
    unread: false,
    scrollPosition: 0,
    avatarURL: null,
    ...overrides,
  };
}

describe('Message helpers', () => {
  it('groups consecutive messages from the same sender', () => {
    const a = msg({ id: '1', author: 'Alice', outgoing: false });
    const b = msg({ id: '2', author: 'alice', outgoing: false });
    const c = msg({ id: '3', author: 'Bob', outgoing: false });
    const d = msg({ id: '4', author: null, outgoing: true });
    assert.equal(continuesSender(b, a), true);
    assert.equal(continuesSender(c, b), false);
    assert.equal(continuesSender(d, c), false);
  });

  it('attaches read receipt to latest read outgoing message, or sent marker to latest sent', () => {
    const m1 = msg({ id: '1', itemID: 'i1', outgoing: true, body: 'hi' });
    const m2 = msg({ id: '2', itemID: 'i2', outgoing: true, body: 'how are you' });
    const pending = msg({ id: '3', outgoing: true, body: 'sending', delivery: 'sending' });

    const unread = receiptMarker([m1, m2, pending], {});
    assert.deepEqual(unread, { messageID: '2', read: false, readers: [] });

    const readViaNetwork = receiptMarker([m1, m2, pending], { i1: ['bob'] });
    assert.deepEqual(readViaNetwork, { messageID: '1', read: true, readers: ['bob'] });
  });

  it('appends latest messages and preserves existing ids and seen state', () => {
    const cached = [
      msg({ id: 'local-1', browserID: 'm1', itemID: 'i1', body: 'one', seen: true, readers: ['bob'] }),
      msg({ id: 'm2', itemID: 'i2', body: 'two' }),
    ];
    const incoming = [
      msg({ id: 'm1', itemID: 'i1', body: 'one', seen: false, readers: [] }),
      msg({ id: 'm2', itemID: 'i2', body: 'two' }),
      msg({ id: 'm3', itemID: 'i3', body: 'three' }),
    ];
    const merged = appendLatest(incoming, cached);
    assert.ok(merged);
    assert.equal(merged.length, 3);
    assert.equal(merged[0].id, 'local-1');
    assert.equal(merged[0].seen, true);
    assert.deepEqual(merged[0].readers, ['bob']);
    assert.equal(merged[2].id, 'm3');
  });

  it('prepends older history and detects overlap', () => {
    const cached = [
      msg({ id: 'm3', itemID: 'i3', body: 'three' }),
      msg({ id: 'm4', itemID: 'i4', body: 'four' }),
    ];
    const olderWindow = [
      msg({ id: 'm1', itemID: 'i1', body: 'one' }),
      msg({ id: 'm2', itemID: 'i2', body: 'two' }),
      msg({ id: 'm3', itemID: 'i3', body: 'three' }),
    ];
    assert.equal(overlapsHistory(olderWindow, cached), true);
    const merged = prependHistory(olderWindow, cached);
    assert.ok(merged);
    assert.deepEqual(merged.map((m) => m.id), ['m1', 'm2', 'm3', 'm4']);
  });
});

describe('InboxNotificationDetector', () => {
  it('suppresses initial baseline and alerts on new unread incoming previews', () => {
    const detector = new InboxNotificationDetector();
    const initial = [conv({ id: 'c1', preview: 'Old · 5분', unread: true })];
    assert.deepEqual(detector.update(initial, null), []);

    // Same preview with updated timestamp should not re-notify
    assert.deepEqual(
      detector.update([conv({ id: 'c1', preview: 'Old · 6분', unread: true })], null),
      [],
    );

    // Self-sent preview should not notify
    assert.deepEqual(
      detector.update([conv({ id: 'c1', preview: '나: 안녕 · 방금', unread: true })], null),
      [],
    );

    // New incoming message notifies (unless open)
    const next = [conv({ id: 'c1', preview: '새 메시지 · 방금', unread: true })];
    assert.equal(detector.update(next, 'c1').length, 0);

    const next2 = [conv({ id: 'c1', preview: '또 새 메시지 · 방금', unread: true })];
    const alerts = detector.update(next2, null);
    assert.equal(alerts.length, 1);
    assert.equal(detector.notificationBody(alerts[0], 'ko'), '또 새 메시지');
  });
});
