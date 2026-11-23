#if os(iOS)
import SwiftUI
import WebKit
import AVFoundation

/// Only used for a weak or ambiguous scan. The photo stays in native memory while the employee answers.
@MainActor private final class AttendanceIdentityPrompt: NSObject {
    private var answer: CheckedContinuation<AttendanceIdentityAnswer?, Never>?
    private weak var alert: UIAlertController?

    func ask(_ question: AttendanceIdentityQuestion, from presenter: UIViewController) async -> AttendanceIdentityAnswer? {
        guard answer == nil, presenter.presentedViewController == nil,
              presenter.viewIfLoaded?.window?.windowScene?.activationState == .foregroundActive else { return nil }
        return await withCheckedContinuation { continuation in
            answer = continuation
            let alert = UIAlertController(title: nil, message: nil, preferredStyle: .alert)
            self.alert = alert
            switch question {
            case let .name(name):
                alert.title = "¿Eres " + name + "?"
                alert.message = "Confirma tu nombre para guardar la marcación."
                alert.addAction(UIAlertAction(title: "Sí, soy yo", style: .default) { [weak self] _ in self?.finish(.confirmed) })
            case .employeeCode:
                alert.title = "Confirma tu código de empleado"
                alert.message = "Hay dos o más rostros parecidos. Ya tomamos la foto."
                alert.addTextField { field in
                    field.placeholder = "Código de empleado"
                    field.autocorrectionType = .no
                    field.isSecureTextEntry = true
                }
                alert.addAction(UIAlertAction(title: "Confirmar", style: .default) { [weak self, weak alert] _ in
                    self?.finish(.code(alert?.textFields?.first?.text ?? ""))
                })
            }
            alert.addAction(UIAlertAction(title: "Cancelar", style: .cancel) { [weak self] _ in self?.finish(nil) })
            NotificationCenter.default.addObserver(self, selector: #selector(cancel),
                name: UIApplication.willResignActiveNotification, object: nil)
            presenter.present(alert, animated: true)
        }
    }

    private func finish(_ value: AttendanceIdentityAnswer?) {
        NotificationCenter.default.removeObserver(self, name: UIApplication.willResignActiveNotification, object: nil)
        let continuation = answer
        answer = nil
        alert = nil
        continuation?.resume(returning: value)
    }

    @objc func cancel() {
        alert?.dismiss(animated: false)
        finish(nil)
    }
}

struct TeamAttendanceView: UIViewRepresentable {
    @EnvironmentObject private var store: PayrollStore
    @EnvironmentObject private var accounts: JACAccountSessions
    /// The terminal has no payroll session. Management is tied to a particular JAC user.
    let administrator: String?
    func makeCoordinator() -> Coordinator { Coordinator(store:store, accounts:accounts, administrator:administrator) }
    func makeUIView(context:Context) -> WKWebView {
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addScriptMessageHandler(context.coordinator,contentWorld:.page,name:"teamAttendance")
        let web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=context.coordinator
        web.uiDelegate=context.coordinator
        if let file=Coordinator.file {web.loadFileURL(file,allowingReadAccessTo:file.deletingLastPathComponent())}
        return web
    }
    func updateUIView(_ web:WKWebView,context:Context) {}
    static func dismantleUIView(_ web:WKWebView,coordinator:Coordinator) {
        coordinator.active=false
        coordinator.speaker.stopSpeaking(at: .immediate)
        coordinator.cancelIdentityPrompt()
        var presenter=web.window?.rootViewController
        while let next=presenter?.presentedViewController {presenter=next}
        (presenter as? AttendanceFaceCamera)?.cancelCapture()
        web.stopLoading();web.configuration.userContentController.removeScriptMessageHandler(forName:"teamAttendance",contentWorld:.page)
    }

    @MainActor final class Coordinator:NSObject,WKNavigationDelegate,WKUIDelegate,WKScriptMessageHandlerWithReply {
        let store:PayrollStore
        let accounts:JACAccountSessions
        let administrator:String?
        let speaker = AVSpeechSynthesizer()
        private let identityPrompt = AttendanceIdentityPrompt()
        var active=true
        func cancelIdentityPrompt() { identityPrompt.cancel() }
        static var file:URL? {Bundle.main.url(forResource:"team",withExtension:"html",subdirectory:"attendance")}
        init(store:PayrollStore,accounts:JACAccountSessions,administrator:String?) {
            self.store=store
            self.accounts=accounts
            self.administrator=administrator
        }
        private var allowed:Bool {
            guard active,accounts.store === store,!store.client.isAttendancePilot,store.client.baseURL==PayrollClient.productionURL else {return false}
            if let administrator {
                guard !accounts.teamKioskOpen,let user=store.overview?.user, user.id==administrator,user.isOwner,user.hasSection(.crm) else {return false}
                return (try? store.client.hasSession()) == true
            }
            return accounts.teamKioskOpen && (try? store.client.hasSession()) == false
        }
        func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void) {
            decisionHandler(Self.file != nil && action.request.url?.standardizedFileURL==Self.file?.standardizedFileURL ? .allow:.cancel)
        }
        func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping(Any?,String?)->Void) {
            guard allowed,message.frameInfo.isMainFrame, Self.file != nil, message.frameInfo.request.url?.standardizedFileURL==Self.file?.standardizedFileURL,
                  let body=message.body as? [String:Any], let action=body["action"] as? String else {replyHandler(nil,"Acceso no disponible.");return}
            Task { @MainActor in
                do {
                    guard self.allowed else {throw APIError.unauthorized}
                    let device=TeamAttendanceDevice.shared, result:Any
                    switch (administrator != nil, action) {
                    case (_, "mode"): result=administrator == nil ? "kiosk":"admin"
                    case (true, "admin"):
                        let payload=body["payload"] as? [String:Any]
                        if let command=payload?["action"] as? String, ["enroll","pair"].contains(command) {throw APIError.forbidden("Usa la inscripción presencial en el kiosco.")}
                        let data=try await store.client.sharedAttendanceAdmin(payload,filters:body["params"] as? [String:String] ?? [:])
                        result=try JSONSerialization.jsonObject(with:data)
                    case (true, "pair"):
                        guard let name=body["name"] as? String else {throw APIError.invalid("Indica el nombre del kiosco.")}
                        try await device.pair(name:name,client:store.client);result=true
                    case (true, "info"):result=try await device.info()
                    case (false, "status"):result=try await device.status()
                    case (true, "enroll"),(true, "verify"),(false, "mark"):
                        guard let web=message.webView, let root=web.window?.rootViewController else {throw APIError.message("Vuelve a abrir Asistencia.")}
                        var presenter=root
                        while let next=presenter.presentedViewController {presenter=next}
                        let employee=body["employee"] as? String, movement=body["movement"] as? String
                        guard action=="mark" ? (employee==nil && ["entry","exit"].contains(movement ?? "")) : (movement==nil && UUID(uuidString:employee ?? "") != nil) else {throw APIError.invalid("Solicitud no válida.")}
                        var capture = try await device.capture(employee:employee,claimedCode:action=="mark" ? body["code"] as? String : nil,movement:movement,enroll:action=="enroll",client:store.client,presenter:presenter,
                            ask: { question in
                                guard self.allowed, web.window != nil else { return nil }
                                return await self.identityPrompt.ask(question, from: presenter)
                            }, allowed:{self.allowed && web.window != nil})
                        if action == "mark", let movement, let name = capture["name"] as? String, self.allowed, web.window != nil {
                            let greeting = movement == "entry" ? "Bienvenido, \(name). Te deseamos un feliz día." : "\(name), ten un buen descanso."
                            capture["greeting"] = greeting
                            if !UIAccessibility.isVoiceOverRunning {
                                let phrase = AVSpeechUtterance(string: greeting)
                                phrase.voice = AVSpeechSynthesisVoice(language: "es-CO") ?? AVSpeechSynthesisVoice(language: "es-ES")
                                speaker.speak(phrase)
                            }
                        }
                        result = capture
                    default:throw APIError.forbidden("Esta acción requiere otra autorización.")
                    }
                    guard self.allowed else {throw APIError.unauthorized}
                    replyHandler(result,nil)
                } catch {replyHandler(nil,error.localizedDescription)}
            }
        }
    }
}
#endif
