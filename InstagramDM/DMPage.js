(() => {
    const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
    const text = (node) => (node?.innerText || node?.textContent || "").trim();
    const label = (node) => node?.getAttribute("aria-label")?.trim() || "";
    const threadID = (path) => /^\/direct\/t\/([\w-]+)\/?$/.exec(path)?.[1] || null;
    const threadList = () => document.querySelector('[data-pagelet="IGDInboxThreadListScrollableAreaPagelet"]');
    const visible = (node) => !!node?.getClientRects().length && !node.closest('[aria-hidden="true"]');
    const composer = () => all('[contenteditable="true"][role="textbox"], main [contenteditable="true"]')
        .find(node => visible(node) && !threadList()?.contains(node));
    const exactUnread = (node) => node.getAttribute('data-unread') === 'true'
        || all('[aria-label]', node).some(item => /^(Unread|읽지 않음)$/i.test(label(item)));
    const allowedURL = (value, hosts) => {
        if (!value) return null;
        try {
            const url = new URL(value, location.origin);
            const trusted = hosts.some(host => url.hostname === host || url.hostname.endsWith('.' + host));
            return url.protocol === 'https:' && !url.username && !url.password && trusted ? url.href : null;
        } catch { return null; }
    };
    const mediaURL = (value) => allowedURL(value, ['instagram.com', 'cdninstagram.com', 'fbcdn.net']);
    const instagramURL = (value) => allowedURL(value, ['instagram.com']);
    const imageURL = (img) => mediaURL(img?.currentSrc || img?.src || img?.getAttribute('src'));
    const profileLabel = (value) => value?.match(/^(.+?)님의 프로필 사진$/)?.[1]
        || value?.match(/^(.+?)['’]s profile (?:picture|photo)$/i)?.[1]
        || value?.match(/^profile (?:picture|photo) of (.+)$/i)?.[1] || null;
    const handleFor = (link) => {
        const href = instagramURL(link?.href);
        const handle = href && /^\/([\w.]+)\/?$/.exec(new URL(href).pathname)?.[1];
        return handle && !/^(direct|accounts|explore|reels|reel|stories|p|about|legal)$/i.test(handle) ? handle : null;
    };
    const avatarLabel = (image) => profileLabel(image?.alt) || profileLabel(label(image))
        || profileLabel(label(image?.closest('a[href]')));
    const avatarIn = (scope) => scope?.querySelector('img[aria-hidden="true"], img');
    const rowIdentity = (node, name) => {
        const avatars = all('img', node).map(img => {
            try { return new URL(img.currentSrc || img.src).pathname; }
            catch { return ""; }
        }).filter(Boolean).sort();
        return 'row:' + JSON.stringify([name, avatars]);
    };

    const conversationRows = () => {
        const found = new Map();
        for (const link of all('a[href*="/direct/t/"]', threadList() || document)) {
            const id = threadID(link.pathname);
            const name = label(link) || text(link.querySelector('[data-thread-title], h2, h3')) || text(link).split('\n')[0];
            if (!id || !name || !visible(link) || found.has(id)) continue;
            found.set(id, {
                node: link, id, threadID: id, name,
                preview: text(link.querySelector('[data-preview]')) || text(link).split('\n').slice(1, 3).join(' · '),
                unread: exactUnread(link), avatarURL: imageURL(avatarIn(link))
            });
        }

        const list = threadList();
        if (!list) return [...found.values()];
        const buttons = all('[role="button"][tabindex], button', list).filter(node =>
            !node.closest('a[href*="/direct/t/"]') && node.querySelector('img[aria-hidden="true"]')
            && visible(node) && !node.querySelector('[role="button"], button')
        );
        const rowsByKey = new Map();
        for (const node of buttons) {
            const leaves = all('span', node).filter(span => !span.children.length && visible(span) && text(span));
            const [title, excerpt] = leaves;
            if (!title) continue;
            const name = text(title);
            const id = rowIdentity(node, name);
            const bold = (element) => element && Number(getComputedStyle(element).fontWeight) >= 600;
            const row = { node, id, threadID: null, name, preview: text(excerpt),
                unread: exactUnread(node) || !!(bold(title) && bold(excerpt)), avatarURL: imageURL(avatarIn(node)) };
            const matches = rowsByKey.get(id) || [];
            matches.push(row);
            rowsByKey.set(id, matches);
        }

        // A duplicated row handle is never used to click a different conversation.
        const registryKey = Symbol.for('InstagramDM.conversationNodes');
        const registry = window[registryKey] ??= { tokens: new WeakMap(), next: 0, prefix: crypto.randomUUID() };
        for (const matches of rowsByKey.values()) {
            for (const row of matches) {
                if (matches.length > 1) {
                    if (!registry.tokens.has(row.node)) registry.tokens.set(row.node, ++registry.next);
                    row.id += ':' + registry.prefix + ':' + registry.tokens.get(row.node);
                }
                found.set(row.id, row);
            }
        }
        return [...found.values()];
    };

    const inboxScroller = (rows) => {
        const list = threadList();
        const boundary = list?.closest('[role="navigation"]') || list;
        let node = rows[0]?.node || list;
        while (node && boundary?.contains(node)) {
            if (node.clientHeight > 0 && /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY)) return node;
            node = node.parentElement;
        }
        return null;
    };

    const scrollInbox = (position, advance) => {
        const area = inboxScroller(conversationRows());
        if (!area) return false;
        const before = area.scrollTop;
        const next = Math.max(0, position) + (advance ? Math.max(48, area.clientHeight * 0.72) : 0);
        area.scrollTo({ top: next, behavior: 'instant' });
        return Math.abs(area.scrollTop - before) >= 1;
    };

    const transcriptSwitchKey = Symbol.for('InstagramDM.transcriptSwitch');
    const transcriptRoot = () => messageList() || document.querySelector('[role="log"], [data-message-list]');

    const activateConversation = (id) => {
        const row = conversationRows().find(item => item.id === id);
        if (!row || !row.node.isConnected) return false;
        const originalThread = threadID(location.pathname);
        const list = transcriptRoot();
        window[transcriptSwitchKey] = originalThread && list ? {
            thread: originalThread,
            oldNodes: new Map(all(messageNodes, list).map(node => [node, node.textContent]))
        } : null;
        row.node.click();
        return true;
    };

    const namedReceipt = /^(?:Seen by\s+|읽은 사람\s*[:：]?\s*)(.+)$/i;
    const singularReceipt = /^(.+?)(?:님이|이|가)\s+읽음$/;
    const genericReceipt = /^(?:Seen|읽음)$/i;
    const receiptLabels = '[data-read-by], [aria-label], [title], img[alt]';
    const readReceipt = (node) => {
        const value = label(node) || node.title || node.getAttribute('alt') || '';
        const readers = node.getAttribute('data-read-by')
            || value.match(namedReceipt)?.[1] || value.match(singularReceipt)?.[1];
        if (readers) return { seen: true, readers: readers.split(/,\s*/).map(name => name.trim())
            .filter(name => name && !/^\d+\s*(?:people|명)|^(everyone|all|모두)$/i.test(name)) };
        return { seen: genericReceipt.test(value), readers: [] };
    };

    const messageNodes = '[data-message-id], [data-item-id], [role="article"], [role="row"]';
    const messageList = () => document.querySelector('[data-pagelet="IGDMessagesList"]');

    const historyArea = (list = messageList()) => {
        if (!list) return null;
        return [list, ...list.children, ...Array.from(list.children).flatMap(node => Array.from(node.children))]
            .find(node => node.clientHeight > 0 && /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY)) || null;
    };

    const historyPosition = (area) => {
        if (!area) return {offset: 0, extent: 0};
        const extent = Math.max(0, area.scrollHeight - area.clientHeight);
        const reverse = getComputedStyle(area).flexDirection === 'column-reverse';
        const offset = Math.max(0, reverse ? -area.scrollTop : extent - area.scrollTop);
        return {offset, extent};
    };

    const scrollHistory = (position = null) => {
        const area = historyArea();
        if (!area) return false;
        const before = historyPosition(area);
        const next = position ?? (before.offset + Math.max(48, area.clientHeight * 0.85));
        const offset = Math.min(Math.max(next, 0), before.extent);
        const reverse = getComputedStyle(area).flexDirection === 'column-reverse';
        area.scrollTo({top: reverse ? -offset : before.extent - offset, behavior: 'instant'});
        return Math.abs(historyPosition(area).offset - before.offset) >= 1;
    };


    const participants = (header, heading) => {
        const peerLink = header && all('a[href]', header).find(link => handleFor(link) && avatarIn(link));
        const avatar = avatarIn(peerLink);
        const peer = peerLink ? {
            name: text(heading) || avatarLabel(avatar) || handleFor(peerLink), avatarURL: imageURL(avatar)
        } : null;
        const ownLink = all('a[href]').find(link => {
            if (threadList()?.contains(link) || messageList()?.contains(link) || header?.contains(link)) return false;
            return !!(handleFor(link) && avatarIn(link) && (profileLabel(label(link)) || avatarLabel(avatarIn(link))));
        });
        const own = ownLink ? {
            name: profileLabel(label(ownLink)) || avatarLabel(avatarIn(ownLink)) || handleFor(ownLink), avatarURL: imageURL(avatarIn(ownLink))
        } : null;
        return { own, peer };
    };

    const groupParticipant = (row) => {
        const group = row.closest('[role="group"][tabindex]');
        if (!group) return null;
        const candidate = group.parentElement;
        const scope = candidate && all('[role="group"][tabindex]', candidate).length === 1 ? candidate : group;
        const outsideMessage = (element) => !element.closest(messageNodes);
        const nameNode = all('[data-sender-name]', scope).find(outsideMessage);
        const avatar = all('img', scope).find(image => outsideMessage(image)
            && (image.hasAttribute('data-sender-avatar') || avatarLabel(image)
                || handleFor(image.closest('a[href]'))));
        const name = text(nameNode) || avatarLabel(avatar) || handleFor(avatar?.closest('a[href]'));
        return name || avatar ? { name, avatarURL: imageURL(avatar) } : null;
    };

    const attachmentsIn = (content) => {
        const attachments = [];
        const seen = new Set();
        const add = (kind, thumbnailURL, sourceURL, title = null, control = null) => {
            const key = [kind, thumbnailURL, sourceURL, title].join('|');
            if (seen.has(key) || attachments.length >= 8) return;
            seen.add(key);
            attachments.push({ id: String(attachments.length), kind, thumbnailURL, sourceURL, title, control });
        };
        const share = all('a[href]', content).map(link => instagramURL(link.href)).find(href =>
            href && /^\/(?:p|reels?|stories)\//.test(new URL(href).pathname));
        const media = all('video,audio', content);
        for (const asset of media) {
            const kind = asset.tagName.toLowerCase();
            const source = mediaURL(asset.currentSrc || asset.src || asset.querySelector('source')?.src);
            const poster = mediaURL(asset.poster);
            add(kind, poster, source, null);
        }
        const isSticker = (image) => {
            if (image.closest('[data-sticker], [data-sticker-id], [data-attachment-type="sticker"]')
                || /^(?:스티커|sticker|animated sticker|gif sticker)$/i.test(image.alt || label(image) || label(image.closest('[role="button"]')))) {
                return true;
            }
            const width = Number(image.getAttribute('width'));
            const height = Number(image.getAttribute('height'));
            const asset = imageURL(image);
            // Instagram's sticker-only rows also use an unlabelled, non-interactive square WebP.
            return !text(content) && !image.closest('button,[role="button"],a[href]')
                && width > 0 && width <= 180 && width === height
                && asset && /\.(webp|gif|png)$/i.test(new URL(asset).pathname);
        };
        const images = all('img', content).filter(image => {
            if (avatarLabel(image) || handleFor(image.closest('a[href]'))) return false;
            const width = Number(image.getAttribute('width'));
            const height = Number(image.getAttribute('height'));
            return imageURL(image) && (isSticker(image) || !(width > 0 && height > 0 && width <= 48 && height <= 48));
        });
        const isStory = share && /^\/stories\//.test(new URL(share).pathname)
            || content.matches('[data-attachment-type="story"], [aria-label="스토리"], [aria-label="Story"]')
            || !!content.querySelector('[data-attachment-type="story"], [aria-label="스토리"], [aria-label="Story"]')
            || all('svg[aria-label], svg title', content).some(node => /^(?:스토리|story)$/i.test(label(node) || text(node)));
        const reel = all('svg[aria-label], svg title', content)
            .find(node => /^(?:클립|릴스|clip|reels?)$/i.test(label(node) || text(node)));
        const reelControl = reel?.closest('[role="button"],button');
        if (isStory) {
            add('story', imageURL(images.at(-1)), share);
        } else if (reel || (share && /^\/reels?\//.test(new URL(share).pathname))) {
            add('reel', imageURL(images.at(-1)), share, null, reelControl);
        } else if (share) {
            add('share', imageURL(images.at(-1)), share);
        } else {
            for (const image of images) {
                const url = imageURL(image);
                if (attachments.some(attachment => attachment.thumbnailURL === url)) continue;
                if (isSticker(image)) {
                    add('sticker', url, url);
                    continue;
                }
                const control = image.closest('[role="button"],button');
                const overlay = control && all('img', control).some(item => {
                    const width = Number(item.getAttribute('width'));
                    const height = Number(item.getAttribute('height'));
                    return item !== image && width > 0 && height > 0 && width <= 48 && height <= 48;
                });
                if (control && overlay && !text(control)) add('video', url, null, null, control);
                else add('image', url, url);
            }
        }
        for (const link of all('a[download], a[data-attachment-name]', content)) {
            const source = mediaURL(link.href);
            if (source) add('file', null, source,
                link.getAttribute('data-attachment-name') || link.getAttribute('download') || text(link) || null);
        }
        return attachments;
    };

    const messageText = (content) => {
        const clone = content.cloneNode(true);
        all('[data-igd-message-actions-hidden], time, script, style', clone).forEach(node => node.remove());
        all(receiptLabels, clone).filter(node => readReceipt(node).seen).forEach(node => node.remove());
        all('br', clone).forEach(node => node.replaceWith(document.createTextNode('\n')));
        return text(clone);
    };

    const parseMessages = (list, hasDedicatedList, people, historyOffset = 0, includeControls = false) => {
        const rows = all(messageNodes, list).filter(row =>
            !threadList()?.contains(row) && !row.closest('[aria-hidden="true"]')
            && (hasDedicatedList || row.hasAttribute('data-message-id') || row.hasAttribute('data-item-id')
                || !!row.closest('[role="grid"]')));
        const candidates = new Set(rows);
        const outerRows = rows.filter(row => {
            for (let parent = row.parentElement; parent && parent !== list; parent = parent.parentElement) {
                if (candidates.has(parent)) return false;
            }
            return true;
        });
        // Instagram virtualizes the transcript. If a variant retains a long transcript, keep
        // a bounded window centered near the browser's current scroll position.
        const area = historyArea(list);
        const viewport = area?.getBoundingClientRect();
        const firstVisible = historyOffset > 0 && viewport ? outerRows.findIndex(row => {
            const rect = row.getBoundingClientRect();
            return rect.height > 0 && rect.bottom >= viewport.top && rect.top <= viewport.bottom;
        }) : -1;
        const start = firstVisible >= 0 ? Math.max(0, firstVisible - 40) : Math.max(0, outerRows.length - 150);
        const result = outerRows.slice(start, start + 150).flatMap((row, index) => {
            const labelIDs = (row.getAttribute('aria-labelledby') || '').trim().split(/\s+/).filter(Boolean);
            const labelledContent = labelIDs.map(id => document.getElementById(id)).find(node => node && row.contains(node));
            const content = row.querySelector('[data-message-text]') || labelledContent
                || row.querySelector('[role="gridcell"]') || row;
            const body = messageText(content);
            const attachments = attachmentsIn(content);
            if (!body && !attachments.length) return [];
            const receipts = all(receiptLabels, row).map(readReceipt);
            const itemID = row.getAttribute('data-item-id') || row.getAttribute('data-message-id');
            const explicitDirection = row.getAttribute('data-outgoing');
            const alignedRight = row.matches('[role="article"]')
                && getComputedStyle(row.parentElement).flexDirection === 'row-reverse';
            const outgoing = explicitDirection === null ? alignedRight : explicitDirection === 'true';
            const person = outgoing ? people.own : groupParticipant(row) || people.peer;
            return [{
                id: itemID || row.id || labelledContent?.id || 'row-' + (start + index),
                itemID, body,
                attachments: includeControls ? attachments : attachments.map(({control, ...attachment}) => ({
                    ...attachment, requiresResolution: !!control && !attachment.sourceURL
                })),
                readers: [...new Set(receipts.flatMap(receipt => receipt.readers))],
                seen: receipts.some(receipt => receipt.seen),
                author: row.getAttribute('data-sender') || person?.name || null,
                avatarURL: mediaURL(row.getAttribute('data-sender-avatar')) || person?.avatarURL || null,
                outgoing, historyOffset
            }];
        });

        if (hasDedicatedList && result.length) {
            // Instagram renders the latest read marker at the end of the list, outside the articles.
            const footer = list.querySelector(':scope > div > div')?.lastElementChild;
            if (footer && !footer.querySelector(messageNodes)) {
                const read = all(receiptLabels, footer).map(readReceipt);
                const lastOutgoing = result.findLast(message => message.outgoing);
                if (lastOutgoing && (genericReceipt.test(text(footer)) || read.some(item => item.seen))) {
                    lastOutgoing.seen = true;
                    lastOutgoing.readers = [...new Set([...lastOutgoing.readers, ...read.flatMap(item => item.readers)])];
                }
            }
        }
        return result;
    };

    const activateAttachment = (messageID, attachmentID) => {
        const list = messageList();
        if (!list || !threadID(location.pathname)) return false;
        const message = parseMessages(list, true, {}, historyPosition(historyArea(list)).offset, true).find(item => item.id === messageID);
        const control = message?.attachments.find(item => item.id === attachmentID)?.control;
        if (!control?.isConnected) return false;
        control.click();
        return true;
    };

    const remoteTyping = (list) => {
        if (!list) return false;
        const pattern = /^(?:(?:.+?\s+(?:is|are)\s+)?typing|(?:.+?\s+)?(?:메시지를\s+)?(?:입력|작성)\s*중)[.…\s]*$/i;
        return all('[data-typing-indicator], [aria-live], [role="status"], [aria-label]', list)
            .some(node => !node.closest(messageNodes) && visible(node)
                && (node.hasAttribute('data-typing-indicator') || pattern.test(label(node) || text(node))));
    };

    const snapshot = () => {
        const thread = threadID(location.pathname);
        const field = composer();
        const chat = field?.closest('[role="main"], main') || document.querySelector('[role="main"], main');
        const liveHeader = document.querySelector('[data-pagelet="IGDInboxHeaderOffMsys"]');
        const heading = chat?.querySelector('[data-thread-title], header h1, header h2, header [role="heading"]')
            || liveHeader?.querySelector('[title], [dir="auto"]');
        const entries = conversationRows();
        const area = inboxScroller(entries);
        const areaTop = area?.getBoundingClientRect().top ?? 0;
        const scrollTop = area?.scrollTop ?? 0;
        const conversations = entries.map(({ node, ...row }) => ({
            ...row,
            scrollPosition: area ? Math.max(0, scrollTop + node.getBoundingClientRect().top - areaTop - area.clientHeight * 0.35) : null
        }));
        const dedicatedList = messageList() || chat?.querySelector('[role="log"], [data-message-list]');
        const list = dedicatedList || chat;
        const people = thread ? participants(liveHeader, heading) : {};
        const history = historyPosition(historyArea(dedicatedList));
        const pendingSwitch = window[transcriptSwitchKey];
        const oldTranscriptVisible = !!(thread && list && pendingSwitch && thread !== pendingSwitch.thread
            && all(messageNodes, list).some(node => pendingSwitch.oldNodes.get(node) === node.textContent));
        const messages = thread && list && !oldTranscriptVisible
            ? parseMessages(list, !!dedicatedList, people, history.offset) : [];
        const transcriptLoading = list?.getAttribute('aria-busy') === 'true'
            || !!list?.querySelector('[role="progressbar"], [aria-busy="true"]');
        const threadReady = !oldTranscriptVisible && !!thread && (messages.length > 0
            || (!transcriptLoading && (!!dedicatedList || (!!field && !!heading))));
        if (pendingSwitch && thread !== pendingSwitch.thread && threadReady) window[transcriptSwitchKey] = null;
        return {
            loginRequired: /^\/(?:accounts\/(?:login|two_factor|onetap)|challenge|checkpoint)(?:\/|$)/.test(location.pathname)
                || !!document.querySelector('input[type="password"]'),
            isDirect: location.pathname.startsWith('/direct/'),
            threadReady,
            remoteTyping: threadReady && remoteTyping(dedicatedList),
            inboxReady: !!threadList() || conversations.length > 0 || !!field || !!dedicatedList,
            thread, title: text(heading), threadAvatarURL: imageURL(avatarIn(liveHeader)), canSend: !!field, conversations, messages,
            historyOffset: history.offset, historyExtent: history.extent,
            inboxScrollTop: scrollTop,
            inboxCanAdvance: !!area && Math.ceil(scrollTop + area.clientHeight) < area.scrollHeight
        };
    };
    const notificationInbox = () => {
        if (location.origin !== 'https://www.instagram.com' || location.pathname !== '/direct/inbox/' || !threadList()) return null;
        const entries = conversationRows().map(({node, ...row}) => row);
        return { conversations: entries };
    };

    return { snapshot, composer, activateConversation, activateAttachment, scrollInbox, scrollHistory, notificationInbox };
})()
