import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  /** "drawer" slides in from the right on desktop and fills the screen on phones. */
  variant?: "dialog" | "drawer";
  footer?: ComponentChildren;
}

export function Modal({ title, onClose, children, variant = "dialog", footer }: ModalProps) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div class="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section class={`modal ${variant}`} role="dialog" aria-label={title}>
        <header class="modal-header">
          <h2>{title}</h2>
          <button class="icon-button" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div class="modal-body">{children}</div>
        {footer && <footer class="modal-footer">{footer}</footer>}
      </section>
    </div>
  );
}
