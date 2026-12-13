const status = document.querySelector(".copy-status");

for (const actions of document.querySelectorAll(".plugin-actions")) {
  const button = actions.querySelector("button");
  const link = actions.querySelector("a");
  button.hidden = false;
  let reset;
  button.addEventListener("click", async () => {
    clearTimeout(reset);
    try {
      await navigator.clipboard.writeText(link.href);
      button.textContent = "Copied ✓";
      status.textContent = link.getAttribute("aria-label") + " link copied.";
      reset = setTimeout(() => { button.textContent = "Copy link"; }, 2200);
    } catch {
      window.prompt("Copy this GitHub link and paste it into Navoke.", link.href);
    }
  });
}
