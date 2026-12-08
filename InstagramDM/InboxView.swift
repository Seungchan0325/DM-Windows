import AppKit
import AVKit
import Observation
import SwiftUI
import UniformTypeIdentifiers

struct InboxView: View {
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.openURL) private var openURL
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ObservedObject var model: InboxModel
    @State private var search = ""
    @State private var drafts = MessageDrafts()
    @State private var replyDrafts: [String: ReplyDraft] = [:]
    @FocusState private var composerFocused: Bool
    @State private var mediaDrafts: [String: URL] = [:]
    @State private var importingMedia = false
    @State private var importThread: String?
    @State private var showsStickers = false
    @State private var showConnection = false
    @State private var lastAutomaticPage: String?
    @State private var hoveredConversation: String?
    @State private var hoveredMessage: String?
    @FocusState private var focusedMessage: String?
    @State private var reactionPickerMessage: String?
    @State private var contextMenuMessage: String?
    @State private var messageOptionsRequest: OptionsRequest?
    @State private var openedAttachment: MessageAttachment?
    @State private var transcriptViewport = TranscriptViewport()
    @State private var positionedTranscript: String?

    private var palette: InboxPalette { InboxPalette(dark: colorScheme == .dark) }
    private var accent: Color { palette.accent }

    private var isLoadingConversation: Bool {
        model.state == .connecting && model.selected != nil && !model.hasCurrentTranscript
    }

    var body: some View {
        VStack(spacing: 0) {
            windowHeader
            panelRule
            HSplitView {
                sidebar.frame(minWidth: 228, idealWidth: 266, maxWidth: 310)
                detail.frame(minWidth: 435, maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(palette.chrome)
        .ignoresSafeArea(.container, edges: .top)
        .foregroundStyle(palette.text)
        .tint(accent)
        .sheet(item: $openedAttachment) { attachment in
            MediaPreview(attachment: attachment, palette: palette)
        }
        .sheet(item: $messageOptionsRequest) { request in
            MessageOptionsPanel(model: model, message: request.message, thread: request.thread)
        }
        .fileImporter(isPresented: $importingMedia, allowedContentTypes: [.image, .movie]) { result in
            guard let thread = importThread else { return }
            importThread = nil
            switch result {
            case .success(let url): mediaDrafts[thread] = url
            case .failure(let error): model.actionError = error.localizedDescription
            }
        }
        .onChange(of: model.selectedThread) { _, _ in
            showsStickers = false
            hoveredMessage = nil
            reactionPickerMessage = nil
            contextMenuMessage = nil
        }
    }

    private var windowHeader: some View {
        HStack {
            Text("InstagramDM")
                .font(.system(size: 13, weight: .semibold))
                .tracking(-0.2)
            Spacer()
            Button { showConnection.toggle() } label: {
                Image(systemName: "waveform.path")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(palette.muted)
                    .frame(width: 31, height: 26)
                    .background(showConnection ? palette.selected : palette.field, in: RoundedRectangle(cornerRadius: 7))
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("연결 상태")
            .help("연결 상태")
            .popover(isPresented: $showConnection, arrowEdge: .top) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("연결 상태").font(.headline)
                    Text(status).foregroundStyle(.secondary)
                    LabeledContent("macOS 알림", value: model.notificationStatus)
                    LabeledContent("DM 응답", value: model.network.responses.formatted())
                    LabeledContent("수신 WebSocket 프레임", value: model.network.incomingFrames.formatted())
                    Button("Instagram 로그인") { model.login(); showConnection = false }
                        .disabled(model.state == .needsBrowser || model.state == .authenticating)
                }
                .padding(18)
                .frame(width: 260)
            }
        }
        .padding(.leading, 88)
        .padding(.trailing, 14)
        .frame(height: 40)
        .background(WindowDragRegion())
        .background(palette.chrome)
    }

    private var sidebar: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 13) {
                Text("받은 메시지").font(.system(size: 23, weight: .semibold))
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass").foregroundStyle(palette.muted)
                    TextField("대화 검색", text: $search).textFieldStyle(.plain)
                }
                .padding(.horizontal, 9)
                .frame(height: 34)
                .background(palette.field, in: RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(palette.rule, lineWidth: 1))
            }
            .padding(17)

            ScrollView {
                LazyVStack(spacing: 3) {
                    ForEach(filtered) { conversation in
                        Button { model.select(conversation.id) } label: {
                            conversationRow(conversation)
                        }
                        .buttonStyle(.plain)
                        .onHover { hovered in
                            if hovered { hoveredConversation = conversation.id }
                            else if hoveredConversation == conversation.id { hoveredConversation = nil }
                        }
                        .disabled(model.state != .ready)
                        .accessibilityAddTraits(model.selected == conversation.id ? [.isSelected] : [])
                        .transition(reduceMotion ? .identity : .conversationArrival)
                    }
                    if search.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                       model.canLoadMore || model.loadingMore {
                        Button { model.loadMore() } label: {
                            if model.loadingMore {
                                ProgressView().controlSize(.small)
                            } else {
                                Text("대화 더 불러오기").font(.caption)
                            }
                        }
                        .buttonStyle(.borderless)
                        .disabled(model.loadingMore || model.state != .ready)
                        .frame(maxWidth: .infinity, minHeight: 34)
                        .task(id: pagingTrigger) {
                            guard !model.loadingMore, model.state == .ready, model.isFocused,
                                  let tail = model.conversations.last?.id, tail != lastAutomaticPage else { return }
                            lastAutomaticPage = tail
                            model.loadMore()
                        }
                    }
                    if filtered.isEmpty && model.state == .ready {
                        Text(search.isEmpty ? "표시할 대화가 없습니다" : "검색 결과가 없습니다")
                            .font(.callout).foregroundStyle(.secondary).padding(.top, 20)
                    }
                }
                .padding(.horizontal, 9)
                .animation(reduceMotion || model.loadingMore ? nil : .messageArrival,
                           value: model.conversations.first?.id)
            }
            panelRule
            HStack(spacing: 7) {
                Circle().fill(model.state == .ready ? palette.connected : palette.muted).frame(width: 6, height: 6)
                Text(status).lineLimit(1)
                Spacer()
                Button { model.reload() } label: { Image(systemName: "arrow.clockwise") }
                    .buttonStyle(.borderless)
                    .help("새로 고침")
            }
            .font(.caption)
            .foregroundStyle(palette.muted)
            .padding(13)
        }
        .background(palette.sidebar)
    }

    private var pagingTrigger: PagingTrigger {
        PagingTrigger(lastID: model.conversations.last?.id, loading: model.loadingMore,
                      ready: model.state == .ready && model.isFocused)
    }

    private struct PagingTrigger: Equatable {
        let lastID: String?
        let loading: Bool
        let ready: Bool
    }

    private var filtered: [Conversation] {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        return query.isEmpty ? model.conversations : model.conversations.filter {
            $0.name.localizedCaseInsensitiveContains(query) || $0.preview.localizedCaseInsensitiveContains(query)
        }
    }

    private func conversationRow(_ conversation: Conversation) -> some View {
        HStack(spacing: 10) {
            avatar(conversation.name, url: conversation.avatarURL, size: 35)
            VStack(alignment: .leading, spacing: 4) {
                Text(conversation.name).font(.system(size: 13, weight: conversation.unread ? .bold : .semibold))
                    .lineLimit(1)
                if !conversation.preview.isEmpty {
                    Text(conversation.preview).font(.caption)
                        .foregroundStyle(model.selected == conversation.id ? palette.selectedText : palette.muted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 6)
            if conversation.unread {
                Circle().fill(accent).frame(width: 7, height: 7).accessibilityLabel("읽지 않음")
            }
        }
        .padding(.horizontal, 9)
        .frame(height: 54)
        .background {
            if model.selected == conversation.id {
                RoundedRectangle(cornerRadius: 10).fill(palette.selected)
                    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(palette.selectionEdge, lineWidth: 1))
            } else if hoveredConversation == conversation.id {
                RoundedRectangle(cornerRadius: 10).fill(palette.hover)
            }
        }
        .contentShape(Rectangle())
        .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: hoveredConversation == conversation.id)
    }

    private var detail: some View {
        Group {
            if model.state == .authenticating {
                InstagramLoginView(model: model)
            } else if isLoadingConversation || ((model.state == .ready || model.state == .paused || model.state == .connecting)
                                                && model.hasCurrentTranscript) {
                conversationPane(model.hasCurrentTranscript ? model.selectedThread : nil)
                    .id(model.selected)
            } else {
                placeholder
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(palette.canvas)
    }

    private var threadHeader: some View {
        HStack(spacing: 10) {
            Button { model.select(nil) } label: { Image(systemName: "chevron.left") }
                .buttonStyle(.borderless)
                .help("받은편지함으로 돌아가기")
                .disabled(model.state != .ready)
            let listAvatar = model.conversations.first { $0.id == model.selected }?.avatarURL
            let openedAvatar = model.selectedThread == model.snapshot?.thread ? model.snapshot?.threadAvatarURL : nil
            avatar(model.title, url: openedAvatar ?? listAvatar, size: 34)
            Text(model.title).font(.headline).lineLimit(1)
            Spacer(minLength: 10)
            if isLoadingConversation {
                HStack(spacing: 7) {
                    if reduceMotion {
                        Image(systemName: "hourglass").foregroundStyle(accent)
                    } else {
                        ProgressView().controlSize(.small)
                    }
                    Text("메시지 불러오는 중")
                }
                .font(.caption.weight(.medium))
                .foregroundStyle(palette.selectedText)
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(palette.selected, in: Capsule())
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("메시지 불러오는 중")
            } else if model.loadingOlder {
                if reduceMotion {
                    Image(systemName: "hourglass")
                        .foregroundStyle(palette.muted)
                        .accessibilityLabel("이전 메시지 불러오는 중")
                } else {
                    ProgressView()
                        .controlSize(.small)
                        .accessibilityLabel("이전 메시지 불러오는 중")
                }
            } else if model.state == .paused || !model.isFocused {
                Label(model.state == .paused ? "연결 일시정지" : "백그라운드 연결",
                      systemImage: model.state == .paused ? "pause.circle" : "rectangle.on.rectangle")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(palette.muted)
            }
        }
        .padding(.horizontal, 20)
        .frame(height: 60)
        .background(palette.chrome)
    }

    private var panelRule: some View {
        Rectangle().fill(palette.rule).frame(height: 1)
            .accessibilityHidden(true)
    }

    private func conversationPane(_ thread: String?) -> some View {
        VStack(spacing: 0) {
            threadHeader
            panelRule
            ConversationMotion(ready: thread != nil, palette: palette) {
                if let thread {
                    GeometryReader { viewport in
                        transcript(thread, viewportHeight: viewport.size.height)
                    }
                    .id(thread)
                }
            }
            panelRule
            if let thread {
                composerBar(thread)
            } else {
                HStack(spacing: 10) {
                    RoundedRectangle(cornerRadius: 8).fill(palette.field).frame(height: 30)
                    RoundedRectangle(cornerRadius: 8).fill(palette.selected).frame(width: 76, height: 30)
                }
                .padding(15)
                .background(palette.chrome)
                .accessibilityHidden(true)
            }
        }
    }

    private func transcript(_ id: String, viewportHeight: CGFloat) -> some View {
        let requestHistory = historyScrollAction(thread: id)
        let messages = model.messages
        let receipt = Message.receiptMarker(in: messages, networkReaders: model.network.readersByThread[id] ?? [:])
        return ScrollViewReader { proxy in
            ScrollView {
                // Measuring the loaded rows together keeps the splice stable as the clip moves.
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(messages.enumerated()), id: \.element.id) { index, message in
                        let continues = index > 0 && message.continuesSender(after: messages[index - 1])
                        messageRow(message, showsSender: !continues, receipt: receipt?.messageID == message.id ? receipt : nil)
                            .background {
                                TranscriptMarker(viewport: transcriptViewport, messageID: message.id)
                                    .accessibilityHidden(true)
                            }
                            .padding(.top, index == 0 ? 0 : (continues ? 4 : 17))
                            .id(message.id)
                            .transition(reduceMotion ? .identity : .messageArrival)
                    }
                    if model.remoteTyping {
                        TypingIndicator(palette: palette)
                            .padding(.leading, 39)
                            .padding(.top, 17)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if model.messages.isEmpty && !model.remoteTyping {
                        Text("화면에서 읽을 수 있는 메시지가 없습니다.")
                            .foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.top, 30)
                    } else {
                        Color.clear.frame(height: 3)
                            .padding(.top, 17)
                            .id(ThreadScrollEnd.bottom)
                            .accessibilityHidden(true)
                    }
                }
                .padding([.horizontal, .top], 20)
                .frame(minHeight: viewportHeight, alignment: .bottom)
                .background(
                    TranscriptScrollLink(viewport: transcriptViewport, onScroll: requestHistory)
                        .accessibilityHidden(true)
                )
                .animation(reduceMotion || model.loadingOlder ? nil : .messageArrival,
                           value: model.messages.last?.id)
            }
            .transaction { transaction in
                if #available(macOS 15, *), model.loadingOlder {
                    transaction.scrollContentOffsetAdjustmentBehavior = .disabled
                }
            }
            .onReceive(model.$messages) { next in
                guard model.selectedThread == id, positionedTranscript == id else { return }
                if let oldest = model.messages.first?.id, model.historyAnchor == oldest,
                   next.first?.id != oldest, next.contains(where: { $0.id == oldest }) {
                    transcriptViewport.capturePrepend()
                } else if !model.loadingOlder, let newTail = next.last?.id, model.messages.last?.id != newTail {
                    transcriptViewport.planMessageArrival(newTail)
                }
            }
            .onChange(of: model.messages.first?.id) { previousFirst, _ in
                guard let previousFirst, model.historyAnchor == previousFirst else { return }
                transcriptViewport.restorePrepend()
            }
            .onChange(of: Self.historyReady(model)) { _, ready in
                if ready { requestHistory(false) }
            }
            .onChange(of: model.messages.last?.id, initial: true) { _, last in
                guard let last, !model.loadingOlder else { return }
                if positionedTranscript != id {
                    Task {
                        try? await Task.sleep(for: .milliseconds(16))
                        guard model.selectedThread == id, !Task.isCancelled else { return }
                        proxy.scrollTo(ThreadScrollEnd.bottom, anchor: .bottom)
                        _ = await transcriptViewport.scrollToLatest(animated: false)
                        guard model.selectedThread == id, !Task.isCancelled else { return }
                        positionedTranscript = id
                        requestHistory(false)
                    }
                } else if transcriptViewport.shouldFollowArrival(last) {
                    Task {
                        if await transcriptViewport.scrollToLatest(animated: !reduceMotion) == false {
                            withAnimation(reduceMotion ? nil : .messageArrival) {
                                proxy.scrollTo(ThreadScrollEnd.bottom, anchor: .bottom)
                            }
                        }
                    }
                }
            }
            .onChange(of: model.remoteTyping) { _, typing in
                if typing, transcriptViewport.isNearLatest, !model.loadingOlder {
                    Task { _ = await transcriptViewport.scrollToLatest(animated: !reduceMotion) }
                }
            }
            .onDisappear {
                if positionedTranscript == id {
                    positionedTranscript = nil
                    transcriptViewport.resetHistory()
                }
            }
        }
    }

    private func composerBar(_ id: String) -> some View {
        let reply = replyDrafts[id]
        return VStack(spacing: 0) {
            if let error = model.actionError {
                Text(error).font(.caption).foregroundStyle(.secondary).padding(.top, 8)
            }
            if let reply {
                HStack(spacing: 10) {
                    replyExcerpt(reply.quote)
                    Spacer(minLength: 8)
                    Button { replyDrafts[id] = nil } label: {
                        Image(systemName: "xmark")
                            .font(.caption.weight(.semibold))
                            .frame(width: 26, height: 26)
                    }
                    .buttonStyle(.plain)
                    .disabled(model.sending)
                    .help("답장 취소")
                    .accessibilityLabel("답장 취소")
                }
                .padding([.horizontal, .top], 15)
            } else if let file = mediaDrafts[id] {
                HStack(spacing: 8) {
                    Label(file.lastPathComponent, systemImage: mediaKind(file) == .video ? "film" : "photo")
                        .lineLimit(1)
                    Button {
                        mediaDrafts[id] = nil
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                    }
                    .buttonStyle(.plain)
                    .disabled(model.sending)
                    .accessibilityLabel("첨부 제거")
                    Spacer()
                }
                .font(.caption)
                .foregroundStyle(palette.muted)
                .padding([.horizontal, .top], 15)
            }
            HStack(spacing: 10) {
                Button {
                    importThread = id
                    importingMedia = true
                } label: {
                    Image(systemName: "paperclip").frame(width: 23, height: 26)
                }
                .buttonStyle(.plain)
                .foregroundStyle(palette.muted)
                .disabled(!model.canSend || reply != nil)
                .help("사진 또는 동영상 첨부")
                .accessibilityLabel("사진 또는 동영상 첨부")
                Button {
                    showsStickers.toggle()
                } label: {
                    Image(systemName: "face.smiling").frame(width: 23, height: 26)
                }
                .buttonStyle(.plain)
                .foregroundStyle(palette.muted)
                .disabled(!model.canSend || reply != nil)
                .help("스티커 보내기")
                .accessibilityLabel("스티커 보내기")
                .popover(isPresented: $showsStickers, arrowEdge: .bottom) {
                    StickerPicker(model: model, thread: id, palette: palette) { showsStickers = false }
                }
                MessageInput(thread: id, drafts: drafts, focused: $composerFocused, palette: palette,
                             canSend: model.canSend, sending: model.sending,
                             hasAttachment: mediaDrafts[id] != nil && reply == nil) {
                    submit(id)
                }
            }
            .padding(15)
            .background(palette.chrome)
        }
    }

    private static func historyReady(_ model: InboxModel) -> Bool {
        model.state == .ready && model.isFocused && model.canLoadOlder && !model.loadingOlder
            && !model.recoveringLatest && !model.sending && model.resolvingAttachmentID == nil
            && model.reactingMessageID == nil
    }

    private func historyScrollAction(thread: String) -> @MainActor (Bool) -> Void {
        let positioned = $positionedTranscript
        return { [weak model, weak transcriptViewport] isScrolling in
            guard let model, let viewport = transcriptViewport,
                  positioned.wrappedValue == thread, model.selectedThread == thread,
                  Self.historyReady(model), let oldest = model.messages.first?.id,
                  viewport.shouldLoadHistory(oldest: oldest, isScrolling: isScrolling) else { return }
            model.loadOlderMessages()
        }
    }

    private enum ThreadScrollEnd { case bottom }

    private func messageRow(_ message: Message, showsSender: Bool, receipt: Message.ReceiptMarker?) -> some View {
        let sender = message.author ?? (message.outgoing ? "나" : "참여자")
        let stickerOnly = message.body.isEmpty && !message.attachments.isEmpty
            && message.attachments.allSatisfy { $0.kind == .sticker }

        return HStack(alignment: .top, spacing: 9) {
            if message.outgoing { Spacer(minLength: 18) }
            if !message.outgoing { senderAvatar(sender, url: message.avatarURL, visible: showsSender) }
            VStack(alignment: message.outgoing ? .trailing : .leading, spacing: 5) {
                if showsSender {
                    Text(sender).font(.caption.weight(.semibold)).foregroundStyle(palette.muted)
                        .lineLimit(1)
                }
                HStack(spacing: 5) {
                    if message.outgoing {
                        messageActions(message)
                        if let receipt {
                            readCheck(receipt)
                        } else {
                            Color.clear.frame(width: 12, height: 0).accessibilityHidden(true)
                        }
                    }
                    VStack(alignment: .leading, spacing: 8) {
                        if let quote = message.quote { replyExcerpt(quote) }
                        ForEach(message.attachments) { attachment in
                            AttachmentCard(attachment: attachment, palette: palette,
                                           resolving: model.resolvingAttachmentID == message.id + ":" + attachment.id) {
                                Task {
                                    if let ready = await model.resolveAttachment(attachment, message: message) {
                                        show(ready)
                                    }
                                }
                            }
                            .disabled(message.delivery != nil)
                        }
                        if !message.body.isEmpty {
                            Text(message.body)
                                .font(.system(size: 13))
                                .lineSpacing(3)
                                .textSelection(.enabled)
                        }
                    }
                    .padding(.vertical, stickerOnly ? 0 : 9)
                    .padding(.horizontal, stickerOnly ? 0 : 12)
                    .background(stickerOnly ? Color.clear : (message.outgoing ? palette.outgoing : palette.incoming),
                                in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(
                        stickerOnly ? Color.clear : palette.rule, lineWidth: 1
                    ))
                    .opacity(message.delivery == nil ? 1 : 0.55)
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: message.delivery)
                    if !message.outgoing { messageActions(message) }
                }
                .contentShape(Rectangle())
                .overlay {
                    if message.delivery == nil {
                        MessageRightClick { contextMenuMessage = message.id }
                            .accessibilityHidden(true)
                    }
                }
                .popover(isPresented: contextMenuBinding(for: message.id),
                         arrowEdge: message.outgoing ? .leading : .trailing) { messageContextMenu(message) }
                .accessibilityAction(named: Text("메시지 메뉴 열기")) {
                    if message.delivery == nil { contextMenuMessage = message.id }
                }
                .onHover { inside in
                    if inside { hoveredMessage = message.id }
                    else if hoveredMessage == message.id { hoveredMessage = nil }
                }
                .focusable(message.delivery == nil, interactions: .activate)
                .focused($focusedMessage, equals: message.id)
                if !message.reactions.isEmpty {
                    reactionBadges(message)
                }
                if message.delivery == .unconfirmed {
                    Text("전송 확인 안 됨").font(.caption).foregroundStyle(palette.muted)
                }
            }
            .frame(maxWidth: 401, alignment: message.outgoing ? .trailing : .leading)
            if message.outgoing { senderAvatar(sender, url: message.avatarURL, visible: showsSender) }
            if !message.outgoing { Spacer(minLength: 18) }
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder
    private func senderAvatar(_ sender: String, url: URL?, visible: Bool) -> some View {
        if visible {
            avatar(sender, url: url, size: 30)
        } else {
            Color.clear.frame(width: 30, height: 0).accessibilityHidden(true)
        }
    }

    private func readCheck(_ receipt: Message.ReceiptMarker) -> some View {
        let status = receipt.read
            ? (receipt.readers.isEmpty ? "읽음" : "읽음 · " + receipt.readers.joined(separator: ", "))
            : "전송됨"
        return Image(systemName: "checkmark")
            .font(.system(size: 9, weight: .semibold))
            .foregroundStyle(receipt.read ? palette.connected : palette.muted.opacity(0.62))
            .frame(width: 12)
            .help(status)
            .accessibilityLabel(status)
    }

    private func replyExcerpt(_ quote: Message.Quote) -> some View {
        HStack(spacing: 8) {
            RoundedRectangle(cornerRadius: 1.5)
                .fill(palette.accent)
                .frame(width: 3, height: 27)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(quote.author).font(.caption.weight(.semibold)).foregroundStyle(palette.selectedText)
                Text(quote.excerpt).font(.caption).foregroundStyle(palette.muted)
            }
            .lineLimit(1)
        }
        .accessibilityElement(children: .combine)
    }

    private func messageActions(_ message: Message) -> some View {
        let visible = message.delivery == nil && (hoveredMessage == message.id || focusedMessage == message.id
            || reactionPickerMessage == message.id || model.reactingMessageID == message.id)
        let isOpen = Binding(get: { reactionPickerMessage == message.id }, set: { open in
            if open { reactionPickerMessage = message.id }
            else if reactionPickerMessage == message.id { reactionPickerMessage = nil }
        })
        return HStack(spacing: 2) {
            Button {
                reactionPickerMessage = message.id
            } label: {
                Group {
                    if model.reactingMessageID == message.id { ProgressView().controlSize(.mini) }
                    else { Image(systemName: "face.smiling").font(.system(size: 13, weight: .medium)) }
                }
                .frame(width: 24, height: 26)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("반응 추가")
            .accessibilityLabel("반응 추가")
            .popover(isPresented: isOpen, arrowEdge: message.outgoing ? .leading : .trailing) {
                ReactionPicker(palette: palette) { emoji in
                    Task {
                        await model.react(emoji, to: message)
                        if reactionPickerMessage == message.id { reactionPickerMessage = nil }
                    }
                }
            }
            Button {
                selectReply(message)
            } label: {
                Image(systemName: "arrowshape.turn.up.left")
                    .font(.system(size: 12, weight: .semibold))
                    .frame(width: 24, height: 26)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("답장")
            .accessibilityLabel("답장")
        }
        .foregroundStyle(palette.muted)
        .background(palette.chrome, in: RoundedRectangle(cornerRadius: 8))
        .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(palette.rule))
        .opacity(visible ? 1 : 0)
        .allowsHitTesting(visible)
        .accessibilityHidden(!visible)
        .disabled(!model.canSend)
        .animation(reduceMotion ? nil : .easeOut(duration: 0.13), value: visible)
        .fixedSize()
    }

    private func selectReply(_ message: Message) {
        guard let thread = model.selectedThread else { return }
        let author = message.author ?? (message.outgoing ? "나" : "참여자")
        let excerpt = message.body.isEmpty ? message.attachments.first?.kind.name ?? "메시지" : message.body
        replyDrafts[thread] = ReplyDraft(id: message.id, quote: .init(author: author, excerpt: excerpt))
        composerFocused = true
    }

    private func contextMenuBinding(for id: String) -> Binding<Bool> {
        Binding(get: { contextMenuMessage == id }, set: { open in
            if open { contextMenuMessage = id }
            else if contextMenuMessage == id { contextMenuMessage = nil }
        })
    }

    private func messageContextMenu(_ message: Message) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            MessageContextControl("반응 추가", icon: "face.smiling", palette: palette) {
                contextMenuMessage = nil
                reactionPickerMessage = message.id
            }
            .disabled(!model.canSend)
            MessageContextControl("답장", icon: "arrowshape.turn.up.left", palette: palette) {
                contextMenuMessage = nil
                selectReply(message)
            }
            .disabled(!model.canSend)
            if !message.body.isEmpty {
                MessageContextControl("텍스트 복사", icon: "doc.on.doc", palette: palette) {
                    contextMenuMessage = nil
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(message.body, forType: .string)
                }
            }
            ForEach(message.attachments) { attachment in
                MessageContextControl(attachment.title ?? "\(attachment.kind.name) 열기", icon: attachment.kind.symbol,
                                      palette: palette) {
                    contextMenuMessage = nil
                    Task {
                        if let ready = await model.resolveAttachment(attachment, message: message) {
                            show(ready)
                        }
                    }
                }
            }
            Rectangle().fill(palette.rule).frame(height: 1)
                .padding(.vertical, 3)
                .accessibilityHidden(true)
            MessageContextControl("Instagram 옵션…", icon: "ellipsis", palette: palette) {
                guard let thread = model.selectedThread else { return }
                contextMenuMessage = nil
                messageOptionsRequest = OptionsRequest(message: message, thread: thread)
            }
            .disabled(!model.canSend)
        }
        .padding(6)
        .frame(width: 184)
        .background(palette.chrome)
    }

    private func reactionBadges(_ message: Message) -> some View {
        HStack(spacing: 5) {
            ForEach(message.reactions) { reaction in
                Button {
                    Task { await model.react(reaction.emoji, to: message) }
                } label: {
                    HStack(spacing: 3) {
                        Text(reaction.emoji)
                        if let count = reaction.count, count > 1 {
                            Text(count.formatted()).monospacedDigit()
                        }
                    }
                    .font(.caption)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(reaction.own ? palette.selected : palette.field, in: Capsule())
                    .overlay(Capsule().strokeBorder(reaction.own ? palette.selectionEdge : palette.rule))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(reaction.own ? "\(reaction.emoji) 반응 취소" : "\(reaction.emoji) 반응 추가")
            }
        }
        .disabled(!model.canSend)
    }

    private func show(_ attachment: MessageAttachment) {
        switch attachment.kind {
        case .reel, .story, .share, .file:
            if let url = attachment.sourceURL { openURL(url) }
            else if attachment.thumbnailURL != nil { openedAttachment = attachment }
        case .image, .sticker, .video, .audio:
            openedAttachment = attachment
        }
    }

    private var placeholder: some View {
        VStack(spacing: 13) {
            Image(systemName: headline.0).font(.system(size: 30, weight: .light)).foregroundStyle(accent)
            Text(headline.1).font(.title3.weight(.semibold))
            if !headline.2.isEmpty {
                Text(headline.2).font(.callout).foregroundStyle(.secondary)
                    .multilineTextAlignment(.center).frame(maxWidth: 330)
            }
            if model.state == .needsBrowser {
                Button("Chromium 선택…") { model.chooseBrowser() }.buttonStyle(.borderedProminent)
            } else if model.state == .loginRequired {
                Button("Instagram 로그인") { model.login() }.buttonStyle(.borderedProminent)
            } else if case .failed = model.state {
                Button("다시 연결") { model.reload() }.buttonStyle(.bordered)
            }
        }
        .padding(25)
    }

    private var headline: (String, String, String) {
        switch model.state {
        case .needsBrowser: return ("app", "Chromium 연결", "설치된 Chromium 또는 Chrome 앱을 선택하세요.")
        case .loginRequired: return ("person.crop.circle", "Instagram 로그인", "InstagramDM 안에서 로그인과 추가 인증을 진행하세요.")
        case .authenticating: return ("person.crop.circle", "Instagram 로그인", "")
        case .paused: return ("pause.circle", "연결 일시정지", "InstagramDM으로 돌아오면 대화를 다시 불러옵니다.")
        case .connecting: return ("arrow.trianglehead.clockwise", "대화 불러오는 중", "")
        case .ready: return ("bubble.left.and.bubble.right", "대화 선택", "받은 메시지에서 대화를 선택하세요.")
        case .failed(let message): return ("exclamationmark.circle", "연결 오류", message)
        }
    }

    private var status: String {
        switch model.state {
        case .needsBrowser: return "Chromium 필요"
        case .connecting: return "연결 중"
        case .loginRequired: return "로그인 필요"
        case .authenticating: return "로그인 중"
        case .paused: return "일시정지"
        case .ready: return model.isFocused ? "연결됨" : "백그라운드 연결"
        case .failed: return "연결 오류"
        }
    }

    private func avatar(_ title: String, url: URL? = nil, size: CGFloat) -> some View {
        ZStack {
            Circle().fill(palette.avatar)
            Text(title.prefix(1).uppercased())
                .font(.system(size: size * 0.39, weight: .semibold))
                .foregroundStyle(accent)
            if let url {
                AsyncImage(url: url) { phase in
                    if let image = phase.image {
                        image.resizable().scaledToFill()
                    }
                }
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(palette.rule, lineWidth: 1))
        .accessibilityHidden(true)
    }

    private func submit(_ id: String) {
        let reply = replyDrafts[id]
        if reply == nil, let file = mediaDrafts[id] {
            guard model.canSend else { return }
            Task {
                let accessed = file.startAccessingSecurityScopedResource()
                defer { if accessed { file.stopAccessingSecurityScopedResource() } }
                if await model.sendMedia(file, kind: mediaKind(file), thread: id), mediaDrafts[id] == file {
                    mediaDrafts[id] = nil
                }
            }
            return
        }
        let text = drafts.textByThread[id, default: ""]
        guard model.canSend, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        Task {
            let submitted = await model.send(text, thread: id, replyingTo: reply?.id, quote: reply?.quote)
            if submitted && drafts.textByThread[id] == text { drafts.textByThread[id] = nil }
            if submitted && replyDrafts[id]?.id == reply?.id { replyDrafts[id] = nil }
        }
    }

    private func mediaKind(_ file: URL) -> MessageAttachment.Kind {
        let type = (try? file.resourceValues(forKeys: [.contentTypeKey]))?.contentType
            ?? UTType(filenameExtension: file.pathExtension)
        return type?.conforms(to: .movie) == true ? .video : .image
    }

    private struct ReplyDraft {
        let id: String
        let quote: Message.Quote
    }

    private struct OptionsRequest: Identifiable {
        let message: Message
        let thread: String
        var id: String { message.id }
    }
}

@Observable
private final class MessageDrafts {
    var textByThread: [String: String] = [:]
}

private struct MessageInput: View {
    let thread: String
    let drafts: MessageDrafts
    let focused: FocusState<Bool>.Binding
    let palette: InboxPalette
    let canSend: Bool
    let sending: Bool
    let hasAttachment: Bool
    let submit: () -> Void

    var body: some View {
        let text = drafts.textByThread[thread, default: ""]
        HStack(spacing: 10) {
            TextField("메시지 쓰기", text: Binding(
                get: { drafts.textByThread[thread, default: ""] },
                set: { drafts.textByThread[thread] = $0 }
            ))
            .focused(focused)
            .textFieldStyle(.plain)
            .padding(.horizontal, 10)
            .frame(height: 30)
            .background(palette.field, in: RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(palette.rule, lineWidth: 1))
            .onSubmit(submit)

            Button(action: submit) {
                if sending { ProgressView().controlSize(.small) }
                else { Label("보내기", systemImage: "arrow.up") }
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .tint(palette.action)
            .disabled(!canSend || (!hasAttachment && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
        }
    }
}

private struct MessageContextControl: View {
    @Environment(\.isEnabled) private var isEnabled
    @State private var hovered = false
    let title: String
    let icon: String
    let palette: InboxPalette
    let action: () -> Void

    init(_ title: String, icon: String, palette: InboxPalette, action: @escaping () -> Void) {
        self.title = title
        self.icon = icon
        self.palette = palette
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Image(systemName: icon)
                    .foregroundStyle(palette.muted)
                    .frame(width: 16)
                Text(title).lineLimit(1).foregroundStyle(palette.text)
                Spacer(minLength: 0)
            }
            .font(.system(size: 12, weight: .medium))
            .padding(.horizontal, 8)
            .frame(height: 29)
            .background(hovered && isEnabled ? palette.hover : Color.clear, in: RoundedRectangle(cornerRadius: 6))
            .opacity(isEnabled ? 1 : 0.45)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovered = $0 }
    }
}

private struct ReactionPicker: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let palette: InboxPalette
    let choose: (String) -> Void
    @State private var expanded = false
    @State private var hoveredEmoji: String?

    private static let extra = [
        "🥰", "😍", "🤩", "😘", "🤣", "😊", "🙃",
        "😉", "🤭", "🤔", "😎", "🤯", "😱", "🥹",
        "😭", "😅", "😬", "🤨", "😴", "🙄", "😤",
        "🔥", "✨", "🎉", "💯", "💖", "💙", "💚",
        "👀", "👏", "🙌", "🙏", "👋", "✌️", "🫶",
        "🤝", "💪", "👌", "✋", "👎", "✅", "😂"
    ].filter { !MessageReaction.choices.contains($0) }

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 2) {
                ForEach(MessageReaction.choices, id: \.self) { emojiButton($0) }
                Button {
                    withAnimation(reduceMotion ? nil : .easeOut(duration: 0.16)) { expanded.toggle() }
                } label: {
                    Image(systemName: expanded ? "minus" : "plus")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(palette.accent)
                        .frame(width: 27, height: 30)
                        .background(palette.selected, in: RoundedRectangle(cornerRadius: 7))
                }
                .buttonStyle(.plain)
                .help(expanded ? "이모지 접기" : "이모지 더 보기")
                .accessibilityLabel(expanded ? "이모지 접기" : "이모지 더 보기")
            }
            if expanded {
                Rectangle().fill(palette.rule).frame(height: 1)
                    .accessibilityHidden(true)
                LazyVGrid(columns: Array(repeating: GridItem(.fixed(27), spacing: 2), count: 7), spacing: 3) {
                    ForEach(Self.extra, id: \.self) { emojiButton($0) }
                }
                .transition(.opacity)
            }
        }
        .padding(8)
        .background(palette.chrome)
    }

    private func emojiButton(_ emoji: String) -> some View {
        Button { choose(emoji) } label: {
            Text(emoji)
                .font(.system(size: 19))
                .frame(width: 27, height: 30)
                .background(hoveredEmoji == emoji ? palette.hover : Color.clear, in: RoundedRectangle(cornerRadius: 7))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(emoji) 반응")
        .onHover { inside in
            if inside { hoveredEmoji = emoji }
            else if hoveredEmoji == emoji { hoveredEmoji = nil }
        }
    }
}

private struct StickerPicker: View {
    @ObservedObject var model: InboxModel
    let thread: String
    let palette: InboxPalette
    let dismiss: () -> Void
    @State private var query = ""
    @State private var options: [StickerOption] = []
    @State private var loading = true
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            TextField("스티커 검색", text: $query)
                .textFieldStyle(.roundedBorder)
            if loading {
                ProgressView().controlSize(.small).frame(maxWidth: .infinity, minHeight: 120)
            } else if let error {
                Text(error).font(.caption).foregroundStyle(palette.muted)
            } else if options.isEmpty {
                Text(query.isEmpty ? "검색어를 입력해 스티커를 찾아보세요." : "검색 결과가 없습니다.")
                    .font(.caption).foregroundStyle(palette.muted)
            } else {
                ScrollView {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 3), spacing: 6) {
                        ForEach(options) { option in
                            Button {
                                Task { if await model.sendSticker(option, thread: thread) { dismiss() } }
                            } label: {
                                AsyncImage(url: option.thumbnailURL) { image in
                                    image.resizable().scaledToFit()
                                } placeholder: {
                                    RoundedRectangle(cornerRadius: 6).fill(palette.field)
                                }
                                .frame(height: 72)
                                .frame(maxWidth: .infinity)
                                .background(palette.field, in: RoundedRectangle(cornerRadius: 6))
                            }
                            .buttonStyle(.plain)
                            .disabled(!model.canSend)
                            .help(option.title)
                            .accessibilityLabel(option.title + " 보내기")
                        }
                    }
                }
                .frame(maxHeight: 235)
            }
        }
        .padding(12)
        .frame(width: 285)
        .onDisappear { Task { await model.closeStickers(thread: thread) } }
        .task(id: query) {
            loading = true
            error = nil
            do {
                try await Task.sleep(for: .milliseconds(250))
                let results = try await model.stickers(matching: query, thread: thread)
                try Task.checkCancellation()
                options = results
                loading = false
            } catch {
                guard !Task.isCancelled else { return }
                self.error = error.localizedDescription
                loading = false
            }
        }
    }
}

private struct InboxPalette {
    let dark: Bool

    var canvas: Color { color(0x111917, 0xF8FAF8) }
    var sidebar: Color { color(0x19221F, 0xEDF3EF) }
    var chrome: Color { color(0x151E1B, 0xF2F6F3) }
    var field: Color { color(0x1D2824, 0xE5EEE8) }
    var rule: Color { color(0x2C3B35, 0xD6E2DB) }
    var text: Color { color(0xECF4EF, 0x142821) }
    var muted: Color { color(0xACBDB4, 0x496057) }
    var accent: Color { color(0x93DEC3, 0x176D56) }
    var selectedText: Color { color(0xC4E7D8, 0x245847) }
    var selected: Color { color(0x233D34, 0xD8EBE1) }
    var selectionEdge: Color { color(0x3D6253, 0xABCDBD) }
    var hover: Color { color(0x232F2A, 0xE2EDE6) }
    var avatar: Color { color(0x2A4037, 0xD9EAE2) }
    var incoming: Color { color(0x202A26, 0xEEF3EF) }
    var outgoing: Color { color(0x254139, 0xDAEBE3) }
    var action: Color { color(0x246E59, 0x18654F) }
    var connected: Color { color(0x85D6A6, 0x197B58) }
    var loadingStroke: Color { color(0x486258, 0xBED5CA) }

    private func color(_ night: UInt32, _ day: UInt32) -> Color {
        let rgb = dark ? night : day
        return Color(red: Double((rgb >> 16) & 255) / 255, green: Double((rgb >> 8) & 255) / 255,
                     blue: Double(rgb & 255) / 255)
    }
}

private extension MessageAttachment.Kind {
    var name: String {
        switch self {
        case .image: "사진"
        case .sticker: "스티커"
        case .story: "스토리"
        case .video: "동영상"
        case .audio: "음성 메시지"
        case .reel: "릴스"
        case .share: "게시물"
        case .file: "파일"
        }
    }

    var symbol: String {
        switch self {
        case .image: "photo"
        case .sticker: "face.smiling"
        case .story: "rectangle.portrait"
        case .video: "play.fill"
        case .audio: "waveform"
        case .reel: "arrow.up.right"
        case .share: "arrow.up.right"
        case .file: "doc"
        }
    }
}

private struct AttachmentCard: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var hovered = false
    let attachment: MessageAttachment
    let palette: InboxPalette
    let resolving: Bool
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            Group {
                if let url = attachment.thumbnailURL {
                    thumbnail(url)
                } else {
                    HStack(spacing: 10) {
                        Image(systemName: attachment.kind.symbol).foregroundStyle(palette.accent)
                            .frame(width: 22)
                        Text(attachment.title ?? attachment.kind.name)
                            .font(.caption.weight(.semibold)).lineLimit(1)
                        Spacer(minLength: 8)
                        if attachment.sourceURL != nil {
                            Image(systemName: "chevron.right").font(.caption2)
                                .foregroundStyle(palette.muted)
                        }
                    }
                    .padding(11)
                    .frame(width: 220)
                    .frame(minHeight: 44)
                    .background(palette.field)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: attachment.kind == .sticker ? 0 : 10))
            .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(
                attachment.kind == .sticker ? Color.clear : (hovered ? palette.selectionEdge : palette.rule), lineWidth: 1
            ))
            .contentShape(RoundedRectangle(cornerRadius: 10))
            .overlay {
                if resolving {
                    ZStack {
                        RoundedRectangle(cornerRadius: 10).fill(.black.opacity(0.36))
                        ProgressView().tint(.white)
                    }
                }
            }
        }
        .buttonStyle(.plain)
        .disabled(!canOpen || resolving)
        .accessibilityLabel(attachment.title ?? attachment.kind.name)
        .accessibilityHint(attachment.kind == .reel ? "기본 브라우저에서 열기" : "미리보기 열기")
        .onHover { hovered = $0 }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: hovered)
    }

    private var canOpen: Bool {
        if attachment.requiresResolution { return true }
        if attachment.kind == .reel { return attachment.sourceURL != nil }
        return attachment.sourceURL != nil || attachment.thumbnailURL != nil
    }

    private func thumbnail(_ url: URL) -> some View {
        let sticker = attachment.kind == .sticker
        let story = attachment.kind == .story
        let width: CGFloat = sticker ? 124 : (story ? 148 : 220)
        let height: CGFloat = sticker ? 124 : (story ? width * 16 / 9 : 142)
        return ZStack(alignment: .bottomTrailing) {
            Rectangle().fill(sticker ? Color.clear : palette.field)
            AsyncImage(url: url) { phase in
                switch phase {
                case .success(let image):
                    image.resizable()
                        .aspectRatio(contentMode: sticker || story ? .fit : .fill)
                        .scaleEffect(hovered && !reduceMotion ? 1.025 : 1)
                case .failure:
                    Image(systemName: attachment.kind.symbol).foregroundStyle(palette.muted)
                default:
                    ProgressView().controlSize(.small)
                }
            }
            .frame(width: width, height: height)
            if attachment.kind != .image && !sticker && !story {
                HStack(spacing: 5) {
                    if attachment.kind == .reel { Text("릴스") }
                    Image(systemName: attachment.kind.symbol)
                }
                .font(.caption.weight(.semibold))
                .foregroundStyle(.white)
                .padding(.horizontal, 8).padding(.vertical, 7)
                .background(.black.opacity(0.72), in: Capsule())
                .padding(8)
            }
        }
        .frame(width: width, height: height)
        .clipped()
    }
}

private struct MediaPreview: View {
    @Environment(\.dismiss) private var dismiss
    @State private var player: AVPlayer?
    @State private var playbackFailed = false
    let attachment: MessageAttachment
    let palette: InboxPalette

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(attachment.title ?? attachment.kind.name).font(.headline).lineLimit(1)
                Spacer()
                Button("닫기") { dismiss() }.keyboardShortcut(.cancelAction)
            }
            .padding(.horizontal, 18).frame(height: 51)
            Rectangle().fill(palette.rule).frame(height: 1)
            Group {
                if let player {
                    AttachmentPlayerView(player: player)
                } else if playbackFailed {
                    Text("재생할 수 없습니다.").foregroundStyle(palette.muted)
                } else if (attachment.kind == .video || attachment.kind == .audio), attachment.sourceURL != nil {
                    ProgressView("재생 준비 중")
                } else if let url = attachment.thumbnailURL {
                    AsyncImage(url: url) { phase in
                        switch phase {
                        case .success(let image): image.resizable().scaledToFit()
                        case .failure: Text("미리보기를 불러오지 못했습니다.").foregroundStyle(palette.muted)
                        default: ProgressView()
                        }
                    }
                } else {
                    Text("미리보기를 불러오지 못했습니다.").foregroundStyle(palette.muted)
                }
            }
            .padding(18)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .foregroundStyle(palette.text)
        .background(palette.canvas)
        .frame(width: 660, height: 470)
        .task {
            if (attachment.kind == .video || attachment.kind == .audio), let url = attachment.sourceURL {
                let asset = AVURLAsset(url: url)
                do {
                    guard try await asset.load(.isPlayable) else {
                        playbackFailed = true
                        return
                    }
                    try Task.checkCancellation()
                    let playback = AVPlayer(playerItem: AVPlayerItem(asset: asset))
                    player = playback
                    playback.play()
                } catch {
                    if !Task.isCancelled { playbackFailed = true }
                }
            }
        }
        .onDisappear { player?.pause() }
    }
}


private struct AttachmentPlayerView: NSViewRepresentable {
    let player: AVPlayer

    func makeNSView(context: Context) -> AVPlayerView {
        let view = AVPlayerView()
        view.controlsStyle = .inline
        view.videoGravity = .resizeAspect
        view.player = player
        return view
    }

    func updateNSView(_ view: AVPlayerView, context: Context) {
        if view.player !== player { view.player = player }
    }

    static func dismantleNSView(_ view: AVPlayerView, coordinator: ()) {
        view.player = nil
    }
}

@MainActor
private final class TranscriptViewport {
    private weak var scrollView: NSScrollView?
    private let markers = NSHashTable<TranscriptMarker.View>.weakObjects()
    private var prepend: Prepend?
    private var followArrival: (id: String, allowed: Bool)?
    private var historyRequest: (oldest: String, time: ContinuousClock.Instant)?

    private struct Prepend {
        let anchor: (id: String, y: CGFloat)?
        let documentHeight: CGFloat
    }

    var isNearLatest: Bool {
        guard let scroll = scrollView, let document = scroll.documentView else { return true }
        let visible = scroll.documentVisibleRect
        let distance = document.isFlipped ? document.bounds.maxY - visible.maxY : visible.minY - document.bounds.minY
        return distance < 78
    }

    func shouldLoadHistory(oldest: String, isScrolling: Bool) -> Bool {
        guard prepend == nil, let scroll = scrollView, let document = scroll.documentView else { return false }
        let visible = scroll.documentVisibleRect
        let distance = document.isFlipped ? visible.minY - document.bounds.minY : document.bounds.maxY - visible.maxY
        // Moving well beyond the prefetch zone arms a fresh approach.
        if distance > 420 { historyRequest = nil }
        guard distance < 310 else { return false }
        let now = ContinuousClock.now
        if let historyRequest, historyRequest.oldest == oldest {
            // After a page with no progress, retry only when scrolling close to the top.
            guard isScrolling, distance < 80, now - historyRequest.time > .seconds(2) else { return false }
        }
        historyRequest = (oldest, now)
        return true
    }

    func attach(_ scroll: NSScrollView) { scrollView = scroll }

    func register(_ marker: TranscriptMarker.View) { markers.add(marker) }

    func resetHistory() {
        prepend = nil
        historyRequest = nil
        followArrival = nil
    }

    func planMessageArrival(_ id: String) { followArrival = (id, isNearLatest) }

    func shouldFollowArrival(_ id: String) -> Bool {
        guard followArrival?.id == id else { return false }
        let allowed = followArrival?.allowed == true
        followArrival = nil
        return allowed
    }

    func scrollToLatest(animated: Bool) async -> Bool {
        try? await Task.sleep(for: .milliseconds(16))
        guard !Task.isCancelled, let scroll = scrollView, let document = scroll.documentView else { return false }
        scroll.layoutSubtreeIfNeeded()
        let clip = scroll.contentView
        var origin = clip.bounds.origin
        origin.y = document.isFlipped ? max(document.bounds.minY, document.bounds.maxY - clip.bounds.height)
            : document.bounds.minY
        if animated {
            NSAnimationContext.runAnimationGroup { context in
                context.duration = 0.26
                context.timingFunction = CAMediaTimingFunction(name: .easeOut)
                clip.animator().setBoundsOrigin(origin)
            } completionHandler: {
                scroll.reflectScrolledClipView(clip)
            }
        } else {
            clip.scroll(to: origin)
            scroll.reflectScrolledClipView(clip)
        }
        return true
    }

    func capturePrepend() {
        guard let scroll = scrollView, let document = scroll.documentView else { return }
        let visible = scroll.documentVisibleRect
        let top = document.isFlipped ? visible.minY : visible.maxY
        var landmark: (id: String, y: CGFloat, distance: CGFloat)?
        for marker in markers.allObjects where marker.enclosingScrollView === scroll {
            let row = marker.convert(marker.bounds, to: document)
            guard let id = marker.messageID, !row.isEmpty, row.intersects(visible) else { continue }
            let y = document.isFlipped ? row.minY : row.maxY
            let distance = abs(y - top)
            if distance < landmark?.distance ?? .infinity { landmark = (id, y, distance) }
        }
        prepend = Prepend(anchor: landmark.map { ($0.id, $0.y) }, documentHeight: document.bounds.height)
    }

    func restorePrepend() {
        // Run after the SwiftUI layout pass, without animating the clip view's position.
        DispatchQueue.main.async { [weak self] in self?.restorePrepend(attempt: 0) }
    }

    private func restorePrepend(attempt: Int) {
        guard let prepend, let scroll = scrollView, let document = scroll.documentView else { return }
        scroll.layoutSubtreeIfNeeded()

        let growth = document.bounds.height - prepend.documentHeight
        let exactDisplacement = prepend.anchor.flatMap { anchor -> CGFloat? in
            guard let marker = markers.allObjects.first(where: {
                $0.messageID == anchor.id && $0.enclosingScrollView === scroll
            }) else { return nil }
            let row = marker.convert(marker.bounds, to: document)
            guard !row.isEmpty else { return nil }
            return (document.isFlipped ? row.minY : row.maxY) - anchor.y
        }
        guard abs(growth) > 0.5 || abs(exactDisplacement ?? 0) > 0.5 || attempt >= 3 else {
            DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(8)) { [weak self] in
                self?.restorePrepend(attempt: attempt + 1)
            }
            return
        }

        self.prepend = nil
        let displacement = exactDisplacement ?? (document.isFlipped ? max(0, growth) : 0)
        guard abs(displacement) > 0.5 else { return }
        let clip = scroll.contentView
        let old = clip.convert(NSPoint(x: 0, y: 0), from: document)
        let moved = clip.convert(NSPoint(x: 0, y: displacement), from: document)
        var origin = clip.bounds.origin
        // Rebase the live origin so movement from wheel and momentum events is preserved.
        origin.y += moved.y - old.y
        clip.scroll(to: origin)
        scroll.reflectScrolledClipView(clip)
    }
}

private struct TranscriptMarker: NSViewRepresentable {
    let viewport: TranscriptViewport
    let messageID: String

    func makeNSView(context: Context) -> View {
        let view = View()
        viewport.register(view)
        return view
    }

    func updateNSView(_ view: View, context: Context) {
        view.messageID = messageID
    }

    final class View: NSView {
        var messageID: String?
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
    }
}

private extension Animation {
    static var messageArrival: Animation { .timingCurve(0.2, 0.8, 0.2, 1, duration: 0.22) }
}

private struct MessageArrivalOffset: ViewModifier, Animatable {
    var progress: CGFloat

    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func body(content: Content) -> some View {
        content.offset(y: 18 * (1 - progress)).opacity(Double(progress))
    }
}

private extension AnyTransition {
    static var conversationArrival: AnyTransition {
        .asymmetric(insertion: .offset(x: -13).combined(with: .opacity), removal: .identity)
    }

    static var messageArrival: AnyTransition {
        .asymmetric(insertion: .modifier(active: MessageArrivalOffset(progress: 0),
                                        identity: MessageArrivalOffset(progress: 1)),
                    removal: .identity)
    }
}

private struct TranscriptMask: Shape {
    var fraction: CGFloat
    let bottom: Bool

    var animatableData: CGFloat {
        get { fraction }
        set { fraction = newValue }
    }

    func path(in rect: CGRect) -> Path {
        let height = rect.height * max(0, min(1, fraction))
        return Path(CGRect(x: rect.minX, y: bottom ? rect.maxY - height : rect.minY,
                           width: rect.width, height: height))
    }
}

private struct ConversationMotion<Transcript: View>: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var entered = false
    @State private var progress: CGFloat
    @State private var showSkeleton: Bool
    let ready: Bool
    let palette: InboxPalette
    @ViewBuilder let transcript: () -> Transcript

    init(ready: Bool, palette: InboxPalette, @ViewBuilder transcript: @escaping () -> Transcript) {
        self.ready = ready
        self.palette = palette
        self.transcript = transcript
        _progress = State(initialValue: ready ? 1 : 0)
        _showSkeleton = State(initialValue: !ready)
    }

    var body: some View {
        GeometryReader { geometry in
            ZStack(alignment: .bottom) {
                if ready {
                    transcript()
                        .mask(TranscriptMask(fraction: reduceMotion ? 1 : progress, bottom: true))
                        .accessibilityHidden(showSkeleton && !reduceMotion)
                        .allowsHitTesting(!showSkeleton || reduceMotion)
                }
                if !ready || (showSkeleton && !reduceMotion) {
                    skeleton(width: geometry.size.width)
                        .offset(y: ready && !reduceMotion ? -19 * progress : 0)
                        .mask(TranscriptMask(fraction: 1 - progress, bottom: false))
                        .accessibilityHidden(true)
                        .allowsHitTesting(false)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipped()
        }
        .task(id: ready) { await updatePhase() }
    }

    private func updatePhase() async {
        if !ready {
            progress = 0
            showSkeleton = true
            entered = reduceMotion
            if !reduceMotion {
                try? await Task.sleep(for: .milliseconds(16))
                if !Task.isCancelled { entered = true }
            }
            return
        }
        guard showSkeleton else { return }
        if reduceMotion {
            progress = 1
            showSkeleton = false
            return
        }
        withAnimation(.timingCurve(0.26, 0.74, 0.3, 1, duration: 0.33)) { progress = 1 }
        try? await Task.sleep(for: .milliseconds(330))
        if !Task.isCancelled { showSkeleton = false }
    }

    private func skeleton(width: CGFloat) -> some View {
        VStack(spacing: 10) {
            skeletonBubble(width: 142, lines: 1, wave: 4, travel: width)
            skeletonBubble(width: 208, lines: 2, wave: 3, travel: width)
            skeletonBubble(width: 173, lines: 1, wave: 2, travel: width, outgoing: true).padding(.top, 8)
            skeletonBubble(width: 112, lines: 1, wave: 1, travel: width, outgoing: true)
            skeletonBubble(width: 185, lines: 2, wave: 0, travel: width).padding(.top, 8)
        }
        .padding(.horizontal, 20)
        .padding(.bottom, 21)
        .frame(maxHeight: .infinity, alignment: .bottom)
    }

    private func skeletonBubble(width: CGFloat, lines: Int, wave: Int, travel: CGFloat, outgoing: Bool = false) -> some View {
        let shown = entered || reduceMotion
        let fromEdge = min(travel * 0.24, 124) * (outgoing ? 1 : -1)
        return VStack(alignment: .leading, spacing: 6) {
            Capsule().fill(palette.loadingStroke).frame(width: width * 0.62, height: 5)
            if lines > 1 {
                Capsule().fill(palette.loadingStroke).frame(width: width * 0.38, height: 5)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 12)
        .frame(width: width, alignment: .leading)
        .background(outgoing ? palette.outgoing : palette.incoming, in: RoundedRectangle(cornerRadius: 12))
        .offset(x: shown ? 0 : fromEdge, y: shown ? 0 : 21)
        .opacity(shown ? 1 : 0)
        .animation(reduceMotion ? nil : .timingCurve(0.22, 1, 0.36, 1, duration: 0.25)
            .delay(Double(wave) * 0.055), value: shown)
        .frame(maxWidth: .infinity, alignment: outgoing ? .trailing : .leading)
    }
}

private struct WindowDragRegion: NSViewRepresentable {
    func makeNSView(context: Context) -> View { View() }

    func updateNSView(_ view: View, context: Context) {}

    final class View: NSView {
        override func mouseDown(with event: NSEvent) {
            window?.performDrag(with: event)
        }
    }
}

private struct TranscriptScrollLink: NSViewRepresentable {
    let viewport: TranscriptViewport
    let onScroll: @MainActor (Bool) -> Void

    func makeNSView(context: Context) -> View { View() }

    func updateNSView(_ view: View, context: Context) {
        view.viewport = viewport
        view.onScroll = onScroll
        view.connect()
    }

    final class View: NSView {
        weak var viewport: TranscriptViewport?
        var onScroll: (@MainActor (Bool) -> Void)?
        private weak var clipView: NSClipView?
        private var observer: NSObjectProtocol?
        private var liveScrollObserver: NSObjectProtocol?

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            connect()
        }

        func connect() {
            guard let scroll = enclosingScrollView, clipView !== scroll.contentView else { return }
            if let observer { NotificationCenter.default.removeObserver(observer) }
            if let liveScrollObserver { NotificationCenter.default.removeObserver(liveScrollObserver) }
            viewport?.attach(scroll)
            let clip = scroll.contentView
            clipView = clip
            clip.postsBoundsChangedNotifications = true
            observer = NotificationCenter.default.addObserver(
                forName: NSView.boundsDidChangeNotification, object: clip, queue: .main
            ) { [weak self] _ in
                DispatchQueue.main.async { self?.onScroll?(false) }
            }
            liveScrollObserver = NotificationCenter.default.addObserver(
                forName: NSScrollView.didLiveScrollNotification, object: scroll, queue: .main
            ) { [weak self] _ in
                DispatchQueue.main.async { self?.onScroll?(true) }
            }
        }

        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        deinit {
            if let observer { NotificationCenter.default.removeObserver(observer) }
            if let liveScrollObserver { NotificationCenter.default.removeObserver(liveScrollObserver) }
        }
    }
}

private struct TypingIndicator: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let palette: InboxPalette

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 24, paused: reduceMotion)) { context in
            HStack(spacing: 5) {
                ForEach(0..<3) { index in
                    let wave = context.date.timeIntervalSinceReferenceDate * 5 - Double(index) * 0.75
                    let rise = reduceMotion ? 0 : max(0, sin(wave))
                    Circle().fill(palette.muted)
                        .frame(width: 5, height: 5)
                        .offset(y: -3 * rise)
                        .opacity(0.52 + rise * 0.48)
                }
            }
        }
        .padding(.horizontal, 13).padding(.vertical, 10)
        .background(palette.incoming, in: Capsule())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("상대가 메시지를 입력 중")
    }
}
