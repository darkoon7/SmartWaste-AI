import { OctagonAlert, RotateCw } from "lucide-react";
import { Component, type ReactNode } from "react";
import { Button, Message } from "./ui";

const KIOSK_RELOAD_MS = 10_000;

/** A rendering bug must not leave a blank screen. The kiosk has no one to press a button: it reloads itself. */
export class ErrorBoundary extends Component<{ kiosk: boolean; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  private timer?: number;

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
    if (this.props.kiosk) this.timer = window.setTimeout(() => location.reload(), KIOSK_RELOAD_MS);
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="crashed" role="alert">
        <Message icon={OctagonAlert} tone="danger" title="Affichage interrompu">
          {this.props.kiosk
            ? "La borne redémarre dans quelques secondes."
            : "Rechargez la page. Les données enregistrées ne sont pas touchées."}
        </Message>
        {!this.props.kiosk && <Button variant="primary" icon={RotateCw} onClick={() => location.reload()}>Recharger</Button>}
      </main>
    );
  }
}
