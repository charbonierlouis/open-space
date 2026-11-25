"use client";

import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Prévenue de l'échec (ex. pour masquer les boutons de caméra devenus inutiles). */
  onError?: (error: unknown) => void;
}

interface State {
  failed: boolean;
}

/**
 * Isole la scène 3D du reste de la page : si elle échoue (contexte WebGL impossible à créer,
 * chargement du chunk en erreur), on n'affiche rien et le fond de page reste, panneau du bridge
 * compris. L'erreur est journalisée une fois.
 */
export class OfficeSceneErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error("Scène 3D indisponible :", error);
    this.props.onError?.(error);
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
