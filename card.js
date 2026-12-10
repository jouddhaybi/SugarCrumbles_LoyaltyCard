// Shared by the customer page and the staff page.
// Draws the stamp card: one glazed donut per stamp, then a gift for the free treat.
const GOAL = 9;

function blobPath(cx, cy, r, amp, lobes, phase) {
  const n = 56;
  let d = "";
  for (let k = 0; k < n; k++) {
    const t = (Math.PI * 2 * k) / n;
    const rr = r + amp * Math.sin(lobes * t + phase);
    d += (k ? "L" : "M") + (cx + rr * Math.cos(t)).toFixed(1) + " " + (cy + rr * Math.sin(t)).toFixed(1);
  }
  return d + "Z";
}

function donutSvg(i) {
  const light = i % 2 === 0;
  const glaze = light ? "#fff3e0" : "#b8602c";
  const sprinkle = light ? "#6b2f12" : "#ffe6c2";
  const dough =
    "M32 3a29 29 0 1 0 0 58a29 29 0 0 0 0-58zM32 23a9 9 0 1 1 0 18a9 9 0 0 1 0-18z";
  const glazePath =
    blobPath(32, 32, 24, 1.5, 7, i) + "M32 20a12 12 0 1 1 0 24a12 12 0 0 1 0-24z";
  let sprinkles = "";
  for (let k = 0; k < 8; k++) {
    const deg = k * 45 + (i * 17) % 30;
    const t = (deg * Math.PI) / 180;
    const x = (32 + 18 * Math.cos(t)).toFixed(1);
    const y = (32 + 18 * Math.sin(t)).toFixed(1);
    const rot = deg + 90 + ((k * 37) % 50) - 25;
    sprinkles += `<rect x="-3.4" y="-1.2" width="6.8" height="2.4" rx="1.2" fill="${sprinkle}" transform="translate(${x} ${y}) rotate(${rot})"/>`;
  }
  return (
    `<svg viewBox="0 0 64 64" aria-hidden="true">` +
    `<path fill="#d9945c" fill-rule="evenodd" d="${dough}"/>` +
    `<path fill="${glaze}" fill-rule="evenodd" d="${glazePath}"/>` +
    sprinkles +
    `</svg>`
  );
}

const GIFT_SVG =
  `<svg viewBox="0 0 64 64" aria-hidden="true">` +
  `<rect x="10" y="28" width="44" height="28" rx="5" fill="#f2b84b"/>` +
  `<rect x="7" y="21" width="50" height="12" rx="4" fill="#ffd36e"/>` +
  `<rect x="29" y="21" width="6" height="35" fill="#a65527"/>` +
  `<path d="M32 21c-9-13-21-6-13.5 0 4 3 13.5 0 13.5 0zm0 0c9-13 21-6 13.5 0-4 3-13.5 0-13.5 0z" fill="none" stroke="#a65527" stroke-width="4" stroke-linejoin="round"/>` +
  `</svg>`;

// idle = true shows an empty placeholder card before a customer is loaded.
// free = word under the gift (default "Free"), label = text for screen readers.
function renderCard(grid, stamps, goal, idle, free, label) {
  let html = "";
  for (let i = 0; i < goal; i++) {
    if (i < stamps) {
      html += `<div class="slot on${i === stamps - 1 ? " latest" : ""}">${donutSvg(i)}</div>`;
    } else {
      html += `<div class="slot"><span>${i + 1}</span></div>`;
    }
  }
  const ready = stamps >= goal;
  html += `<div class="slot gift${ready ? " ready" : ""}">${GIFT_SVG}<b></b></div>`;
  grid.innerHTML = html;
  grid.querySelector(".gift b").textContent = free || "Free";
  grid.dataset.state = idle ? "idle" : "live";
  grid.setAttribute(
    "aria-label",
    label || (idle ? "Stamp card" : `${stamps} of ${goal} stamps${ready ? ", free treat ready" : ""}`)
  );
}

function stampsLeftText(stamps, goal) {
  const left = goal - stamps;
  return `${left} more ${left === 1 ? "stamp" : "stamps"} for a free treat`;
}
