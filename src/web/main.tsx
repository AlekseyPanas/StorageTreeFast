import { render } from "preact";
import { App } from "./App.tsx";
import "./styles.css";

// The pairing token arrives once in the URL; the server stores it as a cookie, so tidy the address bar.
const parameters = new URLSearchParams(location.search);
if (parameters.has("token")) {
  parameters.delete("token");
  history.replaceState(
    null,
    "",
    parameters.size > 0 ? `${location.pathname}?${parameters}` : location.pathname,
  );
}

render(<App />, document.getElementById("app") as HTMLElement);
