import Foundation

enum JSONValue: Codable, Hashable {
    case string(String), number(Double), bool(Bool), object([String: JSONValue]), array([JSONValue]), null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() { self = .null }
        else if let value = try? container.decode(Bool.self) { self = .bool(value) }
        else if let value = try? container.decode(Double.self) { self = .number(value) }
        else if let value = try? container.decode(String.self) { self = .string(value) }
        else if let value = try? container.decode([String: JSONValue].self) { self = .object(value) }
        else { self = .array(try container.decode([JSONValue].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .string(let value): try container.encode(value)
        case .number(let value): try container.encode(value)
        case .bool(let value): try container.encode(value)
        case .object(let value): try container.encode(value)
        case .array(let value): try container.encode(value)
        case .null: try container.encodeNil()
        }
    }

    subscript(_ key: String) -> JSONValue? {
        guard case .object(let value) = self else { return nil }
        return value[key]
    }

    var string: String? {
        switch self {
        case .string(let value): return value
        case .number(let value): return String(format: "%g", value)
        default: return nil
        }
    }

    var bool: Bool? { if case .bool(let value) = self { return value }; return nil }
    var array: [JSONValue]? { if case .array(let value) = self { return value }; return nil }
    var object: [String: JSONValue]? { if case .object(let value) = self { return value }; return nil }
}

struct ManagerAccount: Decodable {
    let name: String
    let role: String
    let signMessages: Bool?
}

struct ChatInstance: Decodable, Identifiable, Hashable {
    let id: String
    let name: String
    let integration: String
    let connectionStatus: String?
    let profilePicUrl: String?
}

struct ChatConversation: Decodable, Identifiable, Hashable {
    let id: String
    let remoteJid: String
    let pushName: String?
    let profilePicUrl: String?
    let unreadCount: Int?

    private enum CodingKeys: String, CodingKey {
        case id, remoteJid, pushName, profilePicUrl, unreadCount
    }

    init(id: String, remoteJid: String, pushName: String?, profilePicUrl: String?, unreadCount: Int?) {
        self.id = id
        self.remoteJid = remoteJid
        self.pushName = pushName
        self.profilePicUrl = profilePicUrl
        self.unreadCount = unreadCount
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        remoteJid = try container.decode(String.self, forKey: .remoteJid)
        id = try container.decodeIfPresent(String.self, forKey: .id) ?? remoteJid
        pushName = try container.decodeIfPresent(String.self, forKey: .pushName)
        profilePicUrl = try container.decodeIfPresent(String.self, forKey: .profilePicUrl)
        unreadCount = try container.decodeIfPresent(Int.self, forKey: .unreadCount)
    }

    var displayName: String { pushName?.isEmpty == false ? pushName! : remoteJid.components(separatedBy: "@").first ?? remoteJid }
    var isGroup: Bool { remoteJid.hasSuffix("@g.us") }
}

struct ChatContact: Decodable, Identifiable {
    let id: String
    let remoteJid: String
    let pushName: String?
    let profilePicUrl: String?
}

struct MessageKey: Codable, Hashable {
    let id: String
    let fromMe: Bool
    let remoteJid: String
    let participant: String?
    let participantAlt: String?
}

struct ChatMessage: Decodable, Identifiable {
    let id: String
    let key: MessageKey
    let pushName: String?
    let messageType: String?
    let message: JSONValue
    let messageTimestamp: JSONValue?
    let status: String?
    let managerSenderName: String?

    var content: JSONValue {
        var current = message
        for _ in 0..<6 {
            let nested = current["ephemeralMessage"]?["message"]
                ?? current["viewOnceMessage"]?["message"]
                ?? current["viewOnceMessageV2"]?["message"]
                ?? current["viewOnceMessageV2Extension"]?["message"]
                ?? current["documentWithCaptionMessage"]?["message"]
                ?? current["deviceSentMessage"]?["message"]
                ?? current["editedMessage"]?["message"]
            guard let nested else { break }
            current = nested
        }
        return current
    }

    var text: String {
        let body = content
        return body["conversation"]?.string
            ?? body["extendedTextMessage"]?["text"]?.string
            ?? body["imageMessage"]?["caption"]?.string
            ?? body["videoMessage"]?["caption"]?.string
            ?? body["documentMessage"]?["caption"]?.string
            ?? body["buttonsResponseMessage"]?["selectedDisplayText"]?.string
            ?? body["listResponseMessage"]?["title"]?.string
            ?? body["templateButtonReplyMessage"]?["selectedDisplayText"]?.string
            ?? body["interactiveResponseMessage"]?["body"]?["text"]?.string
            ?? ""
    }

    var type: String {
        content.object?.keys.first(where: { $0 == "conversation" || ($0.hasSuffix("Message") && $0 != "messageContextInfo") })
            ?? messageType ?? ""
    }
    var timestamp: Date {
        guard let raw = messageTimestamp?.string, let seconds = Double(raw) else { return .distantPast }
        return Date(timeIntervalSince1970: seconds)
    }
    var quoted: [String: JSONValue] { ["key": .object([
        "id": .string(key.id), "fromMe": .bool(key.fromMe), "remoteJid": .string(key.remoteJid)
    ]), "message": message] }
}

struct MessagesPage: Decodable {
    let records: [ChatMessage]
    let pages: Int
}

struct MessagesResponse: Decodable {
    let messages: MessagesPage
}

struct ChatLabel: Decodable, Identifiable {
    let id: String
    let name: String
    let color: String?
}

struct OrganizationContact: Decodable, Identifiable {
    let id: String
    let remoteJid: String
    let customName: String?
    let pushName: String?
    let birthDate: String?
    let labels: [ChatLabel]?
}

struct Organization: Decodable {
    let labels: [ChatLabel]
    let contacts: [OrganizationContact]
}

struct ChatForm: Decodable, Identifiable {
    let id: String
    let title: String
    let description: String?
}
