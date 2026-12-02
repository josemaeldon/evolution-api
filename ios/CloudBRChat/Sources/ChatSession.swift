import Foundation
import SocketIO
import SwiftUI

@MainActor final class ChatSession: ObservableObject {
    @Published var account: ManagerAccount?
    @Published var instances: [ChatInstance] = []
    @Published var selectedInstance: ChatInstance?
    @Published var error: String?
    @Published var loading = false
    @Published var serverAddress = UserDefaults.standard.string(forKey: "serverAddress") ?? ""

    private(set) var api: ChatAPI?
    private var socketManager: SocketManager?
    private var socket: SocketIOClient?
    private var ticketTask: Task<Void, Never>?
    var onMessage: ((ChatMessage) -> Void)?
    var onPresence: (([String], Bool) -> Void)?

    func restore() async {
        guard let url = URL(string: serverAddress), url.scheme == "https" else { return }
        api = ChatAPI(baseURL: url)
        do {
            account = try await api?.me()
            try await loadInstances()
        } catch { account = nil }
    }

    func login(email: String, password: String) async {
        guard let url = URL(string: serverAddress.trimmingCharacters(in: .whitespacesAndNewlines)), url.scheme == "https", url.host != nil else {
            error = ChatAPIError.invalidURL.localizedDescription
            return
        }
        loading = true
        error = nil
        api = ChatAPI(baseURL: url)
        do {
            account = try await api!.login(email: email, password: password)
            UserDefaults.standard.set(url.absoluteString, forKey: "serverAddress")
            try await loadInstances()
        } catch {
            self.error = error.localizedDescription
        }
        loading = false
    }

    func loadInstances() async throws {
        guard let api else { return }
        instances = try await api.instances()
        if let selectedInstance, instances.contains(where: { $0.id == selectedInstance.id }) { return }
        selectedInstance = instances.first
        if let selectedInstance { await connect(to: selectedInstance) }
    }

    func select(_ instance: ChatInstance) async {
        selectedInstance = instance
        await connect(to: instance)
    }

    func logout() async {
        disconnect()
        try? await api?.logout()
        api?.clearSessionCookie()
        account = nil
        instances = []
        selectedInstance = nil
        api = nil
    }

    func connect(to instance: ChatInstance) async {
        disconnect()
        guard let api else { return }
        do {
            let encoded = instance.name.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? instance.name
            let result: JSONValue = try await api.call("/saas/socket-ticket?instanceName=\(encoded)")
            guard let ticket = result["ticket"]?.string else { return }
            let manager = SocketManager(socketURL: api.baseURL, config: [
                .connectParams(["instanceName": instance.name, "ticket": ticket]),
                .forcePolling(true), .reconnects(true), .log(false)
            ])
            let socket = manager.defaultSocket
            socket.on("messages.upsert") { [weak self] data, _ in self?.receiveMessage(data, instance: instance) }
            socket.on("send.message") { [weak self] data, _ in self?.receiveMessage(data, instance: instance) }
            socket.on("presence.update") { [weak self] data, _ in self?.receivePresence(data, instance: instance) }
            socket.on(clientEvent: .reconnect) { [weak self] _, _ in
                Task { await self?.refreshTicket(for: instance) }
            }
            socketManager = manager
            self.socket = socket
            socket.connect()
            ticketTask = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(1800))
                    if !Task.isCancelled { await self?.refreshTicket(for: instance) }
                }
            }
        } catch { self.error = error.localizedDescription }
    }

    private func refreshTicket(for instance: ChatInstance) async {
        guard let api, let manager = socketManager else { return }
        let encoded = instance.name.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? instance.name
        guard let result: JSONValue = try? await api.call("/saas/socket-ticket?instanceName=\(encoded)"),
              let ticket = result["ticket"]?.string else { return }
        manager.setConfigs([.connectParams(["instanceName": instance.name, "ticket": ticket]), .forcePolling(true), .reconnects(true)])
    }

    private func receiveMessage(_ data: [Any], instance: ChatInstance) {
        guard selectedInstance?.id == instance.id, let event = data.first as? [String: Any],
              event["instance"] as? String == instance.name, let payload = event["data"],
              let message = SocketPayloadDecoder.message(from: payload) else { return }
        onMessage?(message)
    }

    private func receivePresence(_ data: [Any], instance: ChatInstance) {
        guard selectedInstance?.id == instance.id, let event = data.first as? [String: Any],
              event["instance"] as? String == instance.name, let payload = event["data"] as? [String: Any],
              let jid = payload["id"] as? String else { return }
        let presences = payload["presences"] as? [String: Any] ?? [:]
        let typing = presences.values.contains { value in
            let state = (value as? [String: Any])?["lastKnownPresence"] as? String ?? value as? String
            return state == "composing" || state == "recording"
        }
        let candidates = [jid, payload["idAlt"] as? String].compactMap { $0 } + Array(presences.keys)
        onPresence?(candidates, typing)
    }

    private func disconnect() {
        ticketTask?.cancel()
        ticketTask = nil
        socket?.removeAllHandlers()
        socket?.disconnect()
        socket = nil
        socketManager = nil
        onMessage = nil
        onPresence = nil
    }
}

@main struct CloudBRChatApp: App {
    @StateObject private var session = ChatSession()

    var body: some Scene {
        WindowGroup {
            Group {
                if session.account == nil { LoginView() }
                else { InstanceListView() }
            }
            .environmentObject(session)
            .task { await session.restore() }
        }
    }
}
