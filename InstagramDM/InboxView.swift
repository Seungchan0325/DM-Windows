import AppKit
import AVKit
import SwiftUI

struct InboxView: View {
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.openURL) private var openURL
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ObservedObject var model: InboxModel
    @State private var search = ""
    @State private var drafts: [String: String] = [:]
    @State private var showConnection = false
    @State private var lastAutomaticPage: String?
    @State private var hoveredConversation: String?
    @State private var openedAttachment: MessageAttachment?
    @State private var lastAutomaticHistory: String?
    @State private var transcriptViewport = TranscriptViewport()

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
                if let thread { transcript(thread).id(thread) }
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

    private func transcript(_ id: String) -> some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 17) {
                    if model.canLoadOlder || model.loadingOlder || lastAutomaticHistory?.hasPrefix(id + ":") == true {
                        historyControl(thread: id)
                    }
                    ForEach(model.messages) { message in
                        messageRow(message)
                            .background {
                                if message.id == (model.historyAnchor ?? model.messages.first?.id) {
                                    TranscriptMarker(viewport: transcriptViewport, id: message.id)
                                        .accessibilityHidden(true)
                                }
                            }
                            .id(message.id)
                            .transition(reduceMotion ? .identity : .messageArrival)
                    }
                    if model.remoteTyping {
                        TypingIndicator(palette: palette)
                            .padding(.leading, 39)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if model.messages.isEmpty && !model.remoteTyping {
                        Text("화면에서 읽을 수 있는 메시지가 없습니다.")
                            .foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.top, 30)
                    } else {
                        Color.clear.frame(height: 3).id(ThreadScrollEnd.bottom).accessibilityHidden(true)
                    }
                }
                .padding([.horizontal, .top], 20)
                .background(
                    TranscriptScrollLink(viewport: transcriptViewport,
                                         onScroll: historyScrollAction(thread: id))
                        .accessibilityHidden(true)
                )
                .animation(reduceMotion || model.loadingOlder ? nil : .messageArrival,
                           value: model.messages.last?.id)
            }
            .initialTranscriptAnchor()
            .onReceive(model.$messages) { next in
                if !model.loadingOlder, let newTail = next.last?.id, model.messages.last?.id != newTail {
                    transcriptViewport.planMessageArrival(newTail)
                }
            }
            .onReceive(model.$historyAnchor) { anchor in
                if let anchor { transcriptViewport.capture(anchor) }
                else { transcriptViewport.clear() }
            }
            .onChange(of: model.messages.first?.id) { previousFirst, _ in
                guard let previousFirst, model.historyAnchor == previousFirst else { return }
                Task { await transcriptViewport.restore(previousFirst) }
            }
            .onChange(of: model.messages.last?.id, initial: true) { previous, last in
                guard last != nil, !model.loadingOlder else { return }
                if previous == nil {
                    Task {
                        if await transcriptViewport.scrollToLatest(animated: false) == false {
                            proxy.scrollTo(ThreadScrollEnd.bottom, anchor: .bottom)
                        }
                    }
                } else if let last, transcriptViewport.shouldFollowArrival(last) {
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
        }
    }

    private func composerBar(_ id: String) -> some View {
        VStack(spacing: 0) {
            if let error = model.actionError {
                Text(error).font(.caption).foregroundStyle(.secondary).padding(.top, 8)
            }
            HStack(spacing: 10) {
                TextField("메시지 쓰기", text: Binding(
                    get: { drafts[id, default: ""] }, set: { drafts[id] = $0 }
                ))
                .textFieldStyle(.plain)
                .padding(.horizontal, 10)
                .frame(height: 30)
                .background(palette.field, in: RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(palette.rule, lineWidth: 1))
                .onSubmit { submit(id) }
                Button { submit(id) } label: { Label("보내기", systemImage: "arrow.up") }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .tint(palette.action)
                    .disabled(!model.canSend || drafts[id, default: ""].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .padding(15)
            .background(palette.chrome)
        }
    }

    private func historyScrollAction(thread: String) -> @MainActor () -> Void {
        let lastRequest = $lastAutomaticHistory
        return { [weak model, weak transcriptViewport] in
            guard let model, let viewport = transcriptViewport,
                  model.state == .ready, model.isFocused, model.canLoadOlder, !model.loadingOlder,
                  viewport.isNearOldest, let oldest = model.messages.first?.id else { return }
            let key = thread + ":" + oldest
            guard lastRequest.wrappedValue != key else { return }
            lastRequest.wrappedValue = key
            model.loadOlderMessages()
        }
    }

    private func historyControl(thread: String) -> some View {
        let head = model.messages.first.map { thread + ":" + $0.id }
        let trigger = PagingTrigger(lastID: head, loading: model.loadingOlder,
                                    ready: model.state == .ready && model.isFocused)
        return Button { model.loadOlderMessages() } label: {
            if model.loadingOlder {
                ProgressView("이전 메시지 불러오는 중").controlSize(.small)
            } else if model.canLoadOlder {
                Label("이전 메시지 불러오기", systemImage: "chevron.up")
            } else {
                Text("이전 메시지가 없습니다")
            }
        }
        .font(.caption)
        .buttonStyle(.borderless)
        .foregroundStyle(palette.muted)
        .disabled(model.loadingOlder || !model.canLoadOlder || !trigger.ready)
        .frame(maxWidth: .infinity, minHeight: 30)
        .task(id: trigger) { historyScrollAction(thread: thread)() }
    }

    private enum ThreadScrollEnd { case bottom }

    private func messageRow(_ message: Message) -> some View {
        let receiptNames = model.network.readersByThread[model.selectedThread ?? ""]?[message.itemID ?? ""] ?? []
        let readers = Set(message.readers).union(receiptNames).sorted()
        let sender = message.author ?? (message.outgoing ? "나" : "참여자")
        let stickerOnly = message.body.isEmpty && !message.attachments.isEmpty
            && message.attachments.allSatisfy { $0.kind == .sticker }

        return HStack(alignment: .top, spacing: 9) {
            if message.outgoing { Spacer(minLength: 18) }
            if !message.outgoing { avatar(sender, url: message.avatarURL, size: 30) }
            VStack(alignment: message.outgoing ? .trailing : .leading, spacing: 5) {
                Text(sender).font(.caption.weight(.semibold)).foregroundStyle(palette.muted)
                    .lineLimit(1)
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(message.attachments) { attachment in
                        AttachmentCard(attachment: attachment, palette: palette,
                                       resolving: model.resolvingAttachmentID == message.id + ":" + attachment.id) {
                            Task {
                                if let ready = await model.resolveAttachment(attachment, message: message) {
                                    show(ready)
                                }
                            }
                        }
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
                if message.seen || !readers.isEmpty {
                    Label(readers.isEmpty ? "읽음" : "읽음 · " + readers.joined(separator: ", "), systemImage: "checkmark")
                        .font(.caption).foregroundStyle(palette.muted)
                }
            }
            .frame(maxWidth: 345, alignment: message.outgoing ? .trailing : .leading)
            if message.outgoing { avatar(sender, url: message.avatarURL, size: 30) }
            if !message.outgoing { Spacer(minLength: 18) }
        }
        .frame(maxWidth: .infinity)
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
        let text = drafts[id, default: ""]
        guard model.canSend, !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
        Task {
            let submitted = await model.send(text, thread: id)
            if submitted && drafts[id] == text { drafts[id] = nil }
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
    weak var marker: TranscriptMarker.View?
    private weak var scrollView: NSScrollView?
    private var pending: Position?
    private var followArrival: (id: String, allowed: Bool)?

    private struct Position {
        let id: String
        let windowY: CGFloat
        let documentHeight: CGFloat
        let originY: CGFloat
    }

    var isNearLatest: Bool {
        guard let scroll = scrollView, let document = scroll.documentView else { return true }
        let visible = scroll.documentVisibleRect
        let distance = document.isFlipped ? document.bounds.maxY - visible.maxY : visible.minY - document.bounds.minY
        return distance < 78
    }

    var isNearOldest: Bool {
        guard let scroll = scrollView, let document = scroll.documentView else { return true }
        let visible = scroll.documentVisibleRect
        let distance = document.isFlipped ? visible.minY - document.bounds.minY : document.bounds.maxY - visible.maxY
        return distance < 74
    }

    func attach(_ scroll: NSScrollView) { scrollView = scroll }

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

    func capture(_ id: String) {
        guard pending?.id != id, let marker, marker.messageID == id,
              let scroll = marker.enclosingScrollView, let document = scroll.documentView else { return }
        scrollView = scroll
        pending = Position(id: id, windowY: marker.convert(.zero, to: nil).y,
                           documentHeight: document.frame.height, originY: scroll.contentView.bounds.origin.y)
    }

    func restore(_ id: String) async {
        guard let position = pending, position.id == id else { return }
        for _ in 0..<8 {
            try? await Task.sleep(for: .milliseconds(16))
            guard pending?.id == id else { return }
            guard let marker, marker.messageID == id, let scroll = scrollView,
                  marker.enclosingScrollView === scroll, let document = scroll.documentView else { continue }
            scroll.layoutSubtreeIfNeeded()
            let clip = scroll.contentView
            let oldY = clip.convert(NSPoint(x: 0, y: position.windowY), from: nil).y
            let newY = marker.convert(.zero, to: clip).y
            let delta = newY - oldY
            guard abs(delta) > 0.5 || document.frame.height > position.documentHeight else { continue }
            var origin = clip.bounds.origin
            origin.y += delta
            clip.scroll(to: origin)
            scroll.reflectScrolledClipView(clip)
            pending = nil
            return
        }
        if let scroll = scrollView, let document = scroll.documentView {
            let growth = document.frame.height - position.documentHeight
            let clip = scroll.contentView
            if growth > 0.5 {
                var origin = clip.bounds.origin
                origin.y = position.originY + (clip.isFlipped ? growth : 0)
                clip.scroll(to: origin)
                scroll.reflectScrolledClipView(clip)
            }
        }
        pending = nil
    }

    func clear() { pending = nil }
}

private struct TranscriptMarker: NSViewRepresentable {
    let viewport: TranscriptViewport
    let id: String

    func makeNSView(context: Context) -> View { View() }

    func updateNSView(_ view: View, context: Context) {
        view.messageID = id
        viewport.marker = view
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

private extension View {
    @ViewBuilder func initialTranscriptAnchor() -> some View {
        if #available(macOS 15, *) {
            defaultScrollAnchor(.bottom, for: .initialOffset)
                .defaultScrollAnchor(.bottom, for: .alignment)
        } else {
            self
        }
    }
}

private struct TranscriptScrollLink: NSViewRepresentable {
    let viewport: TranscriptViewport
    let onScroll: @MainActor () -> Void

    func makeNSView(context: Context) -> View { View() }

    func updateNSView(_ view: View, context: Context) {
        view.viewport = viewport
        view.onScroll = onScroll
        view.connect()
    }

    final class View: NSView {
        weak var viewport: TranscriptViewport?
        var onScroll: (@MainActor () -> Void)?
        private weak var clipView: NSClipView?
        private var observer: NSObjectProtocol?

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            connect()
        }

        func connect() {
            guard let scroll = enclosingScrollView, clipView !== scroll.contentView else { return }
            if let observer { NotificationCenter.default.removeObserver(observer) }
            viewport?.attach(scroll)
            let clip = scroll.contentView
            clipView = clip
            clip.postsBoundsChangedNotifications = true
            observer = NotificationCenter.default.addObserver(
                forName: NSView.boundsDidChangeNotification, object: clip, queue: .main
            ) { [weak self] _ in
                DispatchQueue.main.async { self?.onScroll?() }
            }
        }

        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        deinit {
            if let observer { NotificationCenter.default.removeObserver(observer) }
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
