import { useApp } from "../state/appContext.tsx";

export function Toasts() {
  const { toasts } = useApp();
  return (
    <div class="toasts" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} class={`toast ${toast.tone}`}>
          {toast.text}
        </div>
      ))}
    </div>
  );
}
