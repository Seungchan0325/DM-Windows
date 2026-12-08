import AppKit
import SwiftUI

struct MessageRightClick: NSViewRepresentable {
    let open: () -> Void

    func makeNSView(context: Context) -> CaptureView { CaptureView() }

    func updateNSView(_ view: CaptureView, context: Context) { view.open = open }

    final class CaptureView: NSView {
        var open: (() -> Void)?

        override func hitTest(_ point: NSPoint) -> NSView? {
            guard let event = NSApp.currentEvent,
                  event.type == .rightMouseDown
                    || (event.type == .leftMouseDown && event.modifierFlags.contains(.control)) else { return nil }
            return super.hitTest(point)
        }

        override func rightMouseDown(with event: NSEvent) { open?() }

        override func mouseDown(with event: NSEvent) {
            if event.modifierFlags.contains(.control) { open?() }
            else { super.mouseDown(with: event) }
        }
    }
}

struct MessageOptionsPanel: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var model: InboxModel
    let message: Message
    let thread: String

    @State private var panel: MessageOptions?
    @State private var values: [String: String] = [:]
    @State private var editing = true
    @State private var failure: String?
    @State private var confirmation: MessageOption?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(panel?.displayTitle ?? AppLanguage.current.text("Message Options")).font(.headline)
                Spacer()
                Button("Close") { dismiss() }
                    .keyboardShortcut(.cancelAction)
            }
            if let failure {
                Text(failure).foregroundStyle(.secondary).font(.caption)
            }
            if let panel {
                let additionalOptions = panel.options.filter(wasNotHandledInMenu)
                ScrollView {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(panel.fields) { field in
                            optionField(field)
                        }
                        ForEach(additionalOptions) { option in
                            Button(role: option.destructive ? .destructive : nil) {
                                if option.destructive { confirmation = option }
                                else { Task { await choose(option) } }
                            } label: {
                                HStack {
                                    Text(option.displayLabel)
                                    Spacer(minLength: 0)
                                    Image(systemName: "chevron.right").font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                .contentShape(Rectangle())
                            }
                            .controlSize(.large)
                        }
                        if additionalOptions.isEmpty && panel.fields.isEmpty {
                            Text("No additional options to display.").font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    .disabled(editing)
                }
                .frame(maxHeight: 375)
            } else if editing {
                ProgressView().controlSize(.small)
            }
        }
        .padding(18)
        .frame(width: 365)
        .task {
            do {
                apply(try await model.openMessageOptions(message, thread: thread))
            } catch {
                if !Task.isCancelled { failure = error.localizedDescription }
            }
            editing = false
        }
        .onDisappear { Task { await model.closeMessageOptions(thread: thread) } }
        .alert("Confirm Message Option", isPresented: Binding(
            get: { confirmation != nil }, set: { if !$0 { confirmation = nil } }
        ), presenting: confirmation) { option in
            Button(option.displayLabel, role: .destructive) { Task { await choose(option) } }
            Button("Cancel", role: .cancel) {}
        } message: { option in
            Text("Run “\(option.displayLabel)” in Instagram?")
        }
    }

    private func wasNotHandledInMenu(_ option: MessageOption) -> Bool {
        option.label.range(of: #"^(?:reply(?: to (?:this |the )?message)?|react(?: to (?:this |the )?message)?|답장(?:하기| 보내기)?|반응(?: 추가|하기)?)$"#,
                           options: [.regularExpression, .caseInsensitive]) == nil
    }

    private func optionField(_ field: MessageOptionField) -> some View {
        let draft = Binding(get: { values[field.id] ?? field.value }, set: { values[field.id] = $0 })
        return HStack(alignment: .top, spacing: 8) {
            TextField(field.displayLabel, text: draft, axis: field.multiline ? .vertical : .horizontal)
                .textFieldStyle(.roundedBorder)
                .lineLimit(1...4)
                .onSubmit { Task { await update(field) } }
            Button("Apply") { Task { await update(field) } }
                .disabled(draft.wrappedValue == field.value)
        }
    }

    private func apply(_ newPanel: MessageOptions) {
        let previous = Dictionary(uniqueKeysWithValues: (panel?.fields ?? []).map { ($0.id, $0.value) })
        values = Dictionary(uniqueKeysWithValues: newPanel.fields.map { field in
            if let local = values[field.id], previous[field.id] != local, field.value != local {
                return (field.id, local)
            }
            return (field.id, field.value)
        })
        panel = newPanel
    }

    private func update(_ field: MessageOptionField) async {
        guard !editing, let value = values[field.id], value != field.value else { return }
        editing = true
        failure = nil
        defer { editing = false }
        do {
            if let updated = try await model.updateMessageOptionField(field.id, value: value, thread: thread) {
                apply(updated)
            }
        } catch {
            failure = error.localizedDescription
        }
    }

    private func choose(_ option: MessageOption) async {
        guard !editing else { return }
        editing = true
        failure = nil
        defer { editing = false }
        do {
            for field in panel?.fields ?? [] {
                guard let value = values[field.id], value != field.value else { continue }
                if let updated = try await model.updateMessageOptionField(field.id, value: value, thread: thread) {
                    apply(updated)
                }
            }
            if let next = try await model.chooseMessageOption(option.id, thread: thread) {
                apply(next)
            } else {
                dismiss()
            }
        } catch {
            failure = error.localizedDescription
        }
    }
}
