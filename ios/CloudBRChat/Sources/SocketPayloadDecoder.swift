import Foundation

enum SocketPayloadDecoder {
    static func message(from payload: Any) -> ChatMessage? {
        if let data = payload as? Data {
            return try? JSONDecoder().decode(ChatMessage.self, from: data)
        }
        let safePayload = jsonValue(from: payload)
        guard JSONSerialization.isValidJSONObject(safePayload),
              let data = try? JSONSerialization.data(withJSONObject: safePayload) else { return nil }
        return try? JSONDecoder().decode(ChatMessage.self, from: data)
    }

    private static func jsonValue(from value: Any) -> Any {
        switch value {
        case let data as Data:
            // Socket.IO can expose Buffer fields such as mediaKey as Foundation Data.
            return data.map(Int.init)
        case let dictionary as [String: Any]:
            return dictionary.mapValues(jsonValue)
        case let array as [Any]:
            return array.map(jsonValue)
        case let number as NSNumber:
            return number.doubleValue.isFinite ? number : NSNull()
        case let text as String:
            return text
        case _ as NSNull:
            return NSNull()
        default:
            return NSNull()
        }
    }
}
