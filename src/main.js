import { ClawMachine3D } from "./machine3d.js";
import { PrizeBall3D } from "./ball3d.js";
import bunnyArtwork from "../assets/bunny.png";

const messageComposer = document.getElementById("message-composer");
const messageForm = document.getElementById("message-form");
const customMessageInput = document.getElementById("custom-message");
const stickerPicker = document.getElementById("sticker-picker");
const receiptEditor = document.getElementById("receipt-editor");
const editorStickersLayer = document.getElementById("editor-stickers");
const revealStickersLayer = document.getElementById("reveal-stickers");
const addMessageButton = document.getElementById("add-message-ball");
const soundToggle = document.getElementById("sound-toggle");
const gameStatus = document.getElementById("game-status");
const prizeReveal = document.getElementById("prize-reveal");
const bunnyReveal = document.getElementById("bunny-reveal");
bunnyReveal.querySelector("img").src = bunnyArtwork;
const ballView = document.getElementById("ball-view");
const ball3d = new PrizeBall3D(document.getElementById("ball-canvas"));
const receiptPaper = document.getElementById("receipt-paper");
const revealedMessage = document.getElementById("revealed-message");
const passForwardButton = document.getElementById("pass-it-forward");

const DEFAULT_MESSAGES = [
  "You are doing better than you think.",
  "Small steps still move you forward.",
  "Your kindness is a superpower.",
  "Take a breath. You have got this.",
  "You deserve the same care you give others.",
  "Look at you, still trying. That is brave.",
  "Rest is part of growing, little star.",
  "The world is brighter with you in it.",
];
const STICKERS = [
  ["sleepy-cat", "Sleepy cat"], ["happy-cat", "Happy gray cat"], ["heart", "Heart buddy"], ["sun", "Sunny face"],
  ["flower", "Pink flower"], ["clapper", "Movie clapper"], ["star", "Golden star"], ["mushroom", "Tiny mushroom"],
  ["rainbow", "Rainbow cloud"], ["butterfly", "Butterfly"], ["strawberry", "Strawberry"], ["bow", "Pink bow"],
  ["cloud", "Happy cloud"], ["planet", "Ringed planet"], ["teacup", "Tea cup"], ["shooting-star", "Shooting star"],
].map(([id, label], index) => ({ id, label, index }));
let editorStickers = [];
let stickerSerial = 0;
let stickerDrag = null;
let suppressStickerClick = false;
let ballPointer = null;
let lastBallTap = 0;
let bunnyRevealTimer = 0;

function readSavedMessageBalls() {
  try {
    const records = JSON.parse(localStorage.getItem("claw-machine-message-balls") || "[]");
    return Array.isArray(records) ? records.filter((record) => typeof record?.message === "string" && record.message.trim()).slice(-30) : [];
  } catch { return []; }
}

function setStickerArt(element, name = "heart") {
  const sticker = STICKERS.find((item) => item.id === name) || STICKERS[0];
  const col = sticker.index % 4, row = Math.floor(sticker.index / 4);
  element.style.backgroundPosition = `${col * 100 / 3}% ${row * 100 / 3}%`;
}

function createStickerElement(item, interactive = false) {
  const element = document.createElement("span");
  element.className = "placed-sticker";
  element.dataset.uid = String(item.uid ?? "");
  element.setAttribute("aria-label", STICKERS.find((sticker) => sticker.id === item.id)?.label || "Sticker");
  setStickerArt(element, item.id);
  element.style.left = `${item.x}%`;
  element.style.top = `${item.y}%`;
  element.style.setProperty("--sticker-rotation", `${item.rotation || 0}deg`);
  element.style.setProperty("--sticker-scale", item.scale || 1);
  if (interactive) {
    element.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      stickerDrag = { kind: "placed", uid: item.uid, startX: event.clientX, startY: event.clientY, moved: false };
      element.classList.add("is-dragging");
    });
  }
  return element;
}

function renderEditorStickers() {
  editorStickersLayer.replaceChildren(...editorStickers.map((item) => createStickerElement(item, true)));
}

function renderRevealStickers(stickers = []) {
  const valid = stickers.filter((item) => STICKERS.some((sticker) => sticker.id === item.id));
  revealStickersLayer.replaceChildren(...valid.map((item) => createStickerElement(item, false)));
}

function placeSticker(id, x, y) {
  if (!STICKERS.some((item) => item.id === id)) return;
  const defaults = [[80, 19], [18, 31], [80, 76], [20, 76], [50, 50], [64, 35], [36, 66], [51, 24]];
  const [defaultX, defaultY] = defaults[editorStickers.length % defaults.length];
  editorStickers.push({ id, x: x ?? defaultX, y: y ?? defaultY, rotation: ((stickerSerial * 13) % 25) - 12, scale: 1, uid: stickerSerial++ });
  renderEditorStickers();
}

for (const sticker of STICKERS) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "sticker-choice";
  button.setAttribute("aria-label", `Add ${sticker.label} sticker`);
  button.title = sticker.label;
  const art = document.createElement("span");
  art.className = "sticker-art";
  art.setAttribute("aria-hidden", "true");
  setStickerArt(art, sticker.id);
  button.append(art);
  button.addEventListener("click", () => {
    if (suppressStickerClick) { suppressStickerClick = false; return; }
    placeSticker(sticker.id);
  });
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    stickerDrag = { kind: "palette", id: sticker.id, startX: event.clientX, startY: event.clientY, moved: false };
  });
  stickerPicker.append(button);
}

document.addEventListener("pointermove", (event) => {
  if (!stickerDrag) return;
  if (Math.hypot(event.clientX - stickerDrag.startX, event.clientY - stickerDrag.startY) > 7) stickerDrag.moved = true;
  if (stickerDrag.kind === "palette" && stickerDrag.moved) {
    if (!stickerDrag.ghost) {
      stickerDrag.ghost = document.createElement("span");
      stickerDrag.ghost.className = "sticker-art sticker-drag-ghost";
      setStickerArt(stickerDrag.ghost, stickerDrag.id);
      document.body.append(stickerDrag.ghost);
    }
    stickerDrag.ghost.style.left = `${event.clientX - 34}px`;
    stickerDrag.ghost.style.top = `${event.clientY - 34}px`;
  }
  if (stickerDrag.kind === "placed" && stickerDrag.moved) {
    const item = editorStickers.find((sticker) => sticker.uid === stickerDrag.uid);
    if (!item) return;
    const rect = receiptEditor.getBoundingClientRect();
    item.x = Math.max(5, Math.min(95, (event.clientX - rect.left) / rect.width * 100));
    item.y = Math.max(5, Math.min(95, (event.clientY - rect.top) / rect.height * 100));
    renderEditorStickers();
    stickerDrag = { ...stickerDrag, startX: event.clientX, startY: event.clientY, moved: true };
  }
});
document.addEventListener("pointerup", (event) => {
  if (!stickerDrag) return;
  const drag = stickerDrag;
  stickerDrag = null;
  drag.ghost?.remove();
  if (drag.kind === "palette" && drag.moved) {
    const rect = receiptEditor.getBoundingClientRect();
    if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) {
      placeSticker(drag.id, Math.max(5, Math.min(95, (event.clientX - rect.left) / rect.width * 100)), Math.max(5, Math.min(95, (event.clientY - rect.top) / rect.height * 100)));
    }
    suppressStickerClick = true;
    window.setTimeout(() => { suppressStickerClick = false; }, 250);
  }
  editorStickersLayer.querySelectorAll(".is-dragging").forEach((element) => element.classList.remove("is-dragging"));
});
document.addEventListener("pointercancel", () => { stickerDrag?.ghost?.remove(); stickerDrag = null; });

function saveMessageBalls(records) {
  try { localStorage.setItem("claw-machine-message-balls", JSON.stringify(records.slice(-30))); }
  catch { /* The in-memory prize remains playable if storage is unavailable. */ }
}

function reflectSoundState(enabled) {
  soundToggle.setAttribute("aria-pressed", String(enabled));
  soundToggle.setAttribute("aria-label", enabled ? "Turn machine sounds off" : "Turn machine sounds on");
  soundToggle.textContent = enabled ? "♫ SOUND ON" : "♫ SOUND OFF";
}

function reflectGameStatus(status) {
  gameStatus.textContent = status;
  gameStatus.dataset.status = status.toLowerCase();
}

const machine = new ClawMachine3D(document.getElementById("machine-3d"), handlePrizeDrop, reflectSoundState, reflectGameStatus);
soundToggle.addEventListener("click", () => machine.toggleSound());
const savedMessageBalls = readSavedMessageBalls();
for (const record of savedMessageBalls) machine.addCustomPrize(record);

function showMessageBall(prize) {
  revealedMessage.textContent = prize.message || DEFAULT_MESSAGES[prize.id % DEFAULT_MESSAGES.length];
  renderRevealStickers(prize.stickers || []);
  ball3d.setColor(prize.type === "red" ? "red" : "pink");
  ball3d.resetRotation();
  passForwardButton.textContent = "PASS IT FORWARD";
  ballPointer = null;
  lastBallTap = 0;
  prizeReveal.classList.remove("is-opening", "is-open");
  receiptPaper.classList.remove("unfolded");
  prizeReveal.hidden = false;
  ball3d.resize();
}

function handlePrizeDrop(prize) {
  if (prize.type !== "bunny") {
    showMessageBall(prize);
    return;
  }
  clearTimeout(bunnyRevealTimer);
  bunnyReveal.classList.remove("is-leaving");
  bunnyReveal.hidden = false;
  bunnyRevealTimer = window.setTimeout(() => {
    bunnyReveal.classList.add("is-leaving");
    bunnyRevealTimer = window.setTimeout(() => {
      bunnyReveal.hidden = true;
      bunnyReveal.classList.remove("is-leaving");
    }, 240);
  }, 1540);
}

function openBallReceipt() {
  if (prizeReveal.hidden || prizeReveal.classList.contains("is-open") || prizeReveal.classList.contains("is-opening")) return;
  prizeReveal.classList.add("is-opening");
  ball3d.open(() => {
    prizeReveal.classList.remove("is-opening");
    prizeReveal.classList.add("is-open");
    receiptPaper.classList.add("unfolded");
  });
}

function closeNoteDialogs() {
  clearTimeout(bunnyRevealTimer);
  messageComposer.hidden = true;
  prizeReveal.hidden = true;
  bunnyReveal.hidden = true;
  bunnyReveal.classList.remove("is-leaving");
  prizeReveal.classList.remove("is-opening", "is-open");
  receiptPaper.classList.remove("unfolded");
  ballView.classList.remove("is-dragging");
  ballPointer = null;
  ball3d.resetRotation();
  stickerDrag?.ghost?.remove();
  stickerDrag = null;
}

ballView.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 && event.pointerType === "mouse") return;
  event.preventDefault();
  ballPointer = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
  ballView.setPointerCapture(event.pointerId);
  ballView.classList.add("is-dragging");
});
ballView.addEventListener("pointermove", (event) => {
  if (!ballPointer || ballPointer.id !== event.pointerId) return;
  const dx = event.clientX - ballPointer.x, dy = event.clientY - ballPointer.y;
  if (Math.hypot(dx, dy) > 4) ballPointer.moved = true;
  if (ballPointer.moved) ball3d.rotate(dx, dy);
  ballPointer.x = event.clientX; ballPointer.y = event.clientY;
});
ballView.addEventListener("pointerup", (event) => {
  if (!ballPointer || ballPointer.id !== event.pointerId) return;
  const tap = !ballPointer.moved;
  ballPointer = null;
  ballView.classList.remove("is-dragging");
  if (!tap) { lastBallTap = 0; return; }
  const now = performance.now();
  if (now - lastBallTap < 360) { lastBallTap = 0; openBallReceipt(); }
  else lastBallTap = now;
});
ballView.addEventListener("pointercancel", () => { ballPointer = null; ballView.classList.remove("is-dragging"); });
ballView.addEventListener("dblclick", (event) => { event.preventDefault(); openBallReceipt(); });
ballView.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openBallReceipt(); }
});

addMessageButton.addEventListener("click", () => {
  customMessageInput.value = "";
  editorStickers = [];
  renderEditorStickers();
  messageComposer.hidden = false;
  window.setTimeout(() => customMessageInput.focus(), 0);
});
document.querySelectorAll("[data-close-dialog]").forEach((button) => button.addEventListener("click", closeNoteDialogs));
for (const dialog of [messageComposer, prizeReveal, bunnyReveal]) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && !suppressStickerClick) closeNoteDialogs();
  });
}
messageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const record = {
    message: customMessageInput.value.trim(),
    stickers: editorStickers.map(({ id, x, y, rotation, scale }) => ({ id, x, y, rotation, scale })),
  };
  if (!record.message) return;
  machine.addCustomPrize(record);
  savedMessageBalls.push(record);
  while (savedMessageBalls.length > 30) savedMessageBalls.shift();
  saveMessageBalls(savedMessageBalls);
  customMessageInput.value = "";
  editorStickers = [];
  renderEditorStickers();
  closeNoteDialogs();
  addMessageButton.textContent = "✓ Message ball added";
  window.setTimeout(() => { addMessageButton.textContent = "＋ Add a message ball"; }, 1800);
});

passForwardButton.addEventListener("click", async () => {
  const note = `${revealedMessage.textContent}\n\n— a little note from the claw machine`;
  try {
    if (navigator.share) await navigator.share({ title: "A little reminder for you", text: note });
    else if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(note);
    else throw new Error("Sharing is unavailable here");
    passForwardButton.textContent = navigator.share ? "Passed along ✨" : "Copied to share ✨";
  } catch (error) {
    if (error?.name !== "AbortError") passForwardButton.textContent = "Try sharing again";
  }
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && (!messageComposer.hidden || !prizeReveal.hidden || !bunnyReveal.hidden)) {
    event.preventDefault();
    closeNoteDialogs();
  }
});

window.addEventListener("beforeunload", () => { machine.dispose(); ball3d.dispose(); });
