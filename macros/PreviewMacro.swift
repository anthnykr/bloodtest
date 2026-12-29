import SwiftParser
import SwiftSyntax
import SwiftSyntaxBuilder
import SwiftSyntaxMacros

// The enclosing #Preview moves this marked property onto its local view.
public struct PreviewableMacro: PeerMacro {
    public static func expansion(of node: AttributeSyntax, providingPeersOf declaration: some DeclSyntaxProtocol,
                                 in context: some MacroExpansionContext) -> [DeclSyntax] { [] }
}

// Each expansion lives in the declaring file, including access to private
// views. The Wasm export table doubles as a manifest of active previews.
public struct PreviewMacro: DeclarationMacro {
    public static func expansion(of node: some FreestandingMacroExpansionSyntax,
                                 in context: some MacroExpansionContext) throws -> [DeclSyntax] {
        guard let closure = node.trailingClosure, let location = context.location(of: node) else {
            throw MacroExpansionErrorMessage("Expected #Preview { ... }")
        }
        var name = ""
        if let argument = node.arguments.first {
            guard let title = argument.expression.as(StringLiteralExprSyntax.self)?.representedLiteralValue else {
                throw MacroExpansionErrorMessage("Preview names must be string literals")
            }
            name = title
        }
        let file = location.file.as(StringLiteralExprSyntax.self)?.representedLiteralValue ?? ""
        let key = "preview:\(file):\(location.line):\(location.column):\(name)"
        let entry = context.makeUniqueName("preview")
        // Previewable declarations need view identity across body evaluations.
        var members: [VariableDeclSyntax] = [], body: [CodeBlockItemSyntax] = []
        for item in closure.statements {
            if var variable = item.item.as(VariableDeclSyntax.self),
               let marker = variable.attributes.firstIndex(where: { $0.as(AttributeSyntax.self)?.attributeName.trimmedDescription == "Previewable" }) {
                variable.attributes.remove(at: marker)
                members.append(variable)
            } else { body.append(item) }
        }
        if !members.isEmpty {
            let view = context.makeUniqueName("PreviewView")
            return ["""
                @_expose(wasm, \(literal: key))
                public func \(entry)() {
                    struct \(view): SwiftUI.View {
                        \(raw: members.map(\.description).joined(separator: "\n"))
                        var body: some SwiftUI.View { \(CodeBlockItemListSyntax(body)) }
                    }
                    SwiftUI._mountPreview { \(view)() }
                }
                """]
        }
        return ["""
            @_expose(wasm, \(literal: key))
            public func \(entry)() {
                SwiftUI._mountPreview \(closure)
            }
            """]
    }
}
