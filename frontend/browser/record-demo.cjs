// Run from frontend with the numeric loopback dev server and SAM already running.
const fs = require("node:fs");
const { chromium } = require("playwright");
const { expect } = require("@playwright/test");
const dir = "../docs/world/";
async function record(b, p) {
  const encoder = await b.newPage();
  await p.bringToFront();
  await encoder.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1280;
    canvas.height = 840;
    const context = canvas.getContext("2d");
    const stream = canvas.captureStream(15);
    const recorder = new MediaRecorder(stream, {
      mimeType: "video/webm;codecs=vp8",
      videoBitsPerSecond: 3100000,
    });
    const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    window.draw = async (data) => {
      const i = new Image();
      i.src = "data:image/jpeg;base64," + data;
      await i.decode();
      context.drawImage(i, 0, 0, 1280, 840);
      if (recorder.state === "inactive") recorder.start();
    };
    window.finish = () =>
      new Promise((resolve) => {
        recorder.onstop = async () => {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          stream.getTracks().forEach((t) => t.stop());
          const video = document.createElement("video");
          video.muted = true;
          video.src = URL.createObjectURL(blob);
          await video.play();
          await new Promise((r) => setTimeout(r, 900));
          const reader = new FileReader();
          reader.onload = () =>
            resolve({
              url: reader.result,
              width: video.videoWidth,
              frames: video.getVideoPlaybackQuality().totalVideoFrames,
            });
          reader.readAsDataURL(blob);
        };
        recorder.stop();
      });
  });
  const cdp = await p.context().newCDPSession(p);
  let capturing = true,
    drawing = false,
    frames = 0;
  cdp.on("Page.screencastFrame", async (e) => {
    await cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId });
    if (!capturing || drawing) return;
    drawing = true;
    try {
      await encoder.evaluate((d) => window.draw(d), e.data);
      frames++;
    } finally {
      drawing = false;
    }
  });
  const start = Date.now();
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 85,
    maxWidth: 1280,
    maxHeight: 840,
    everyNthFrame: 2,
  });
  return async () => {
    capturing = false;
    await cdp.send("Page.stopScreencast");
    while (drawing) await p.waitForTimeout(50);
    const seconds = (Date.now() - start) / 1000;
    console.log({ seconds, frames });
    const data = await encoder.evaluate(() => window.finish());
    console.log("Decoded", data.width, data.frames);
    if (!data.frames || frames < 60 || data.width !== 1280)
      throw Error("Insufficient recording");
    fs.writeFileSync(
      dir + "walkthrough.webm",
      Buffer.from(data.url.split(",")[1], "base64"),
    );
    await encoder.close();
  };
}
async function run() {
  const b = await chromium.launch({
    channel: "chrome",
    args: [
      // Avoid a cold rendering stall in headless Chrome during the entrance.
      "--disable-gpu",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--disable-backgrounding-occluded-windows",
    ],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 840 } });
    const $ = (s) => p.locator(s),
      pause = (ms) => p.waitForTimeout(ms),
      click = async (s) => $(s).first().click();
    const photo = async (name, fullPage = false) => {
      await p.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode()));
      });
      await p.screenshot({
        path: dir + name + ".jpg",
        quality: 88,
        fullPage,
        mask: [$(".mission-strip strong:visible")],
      });
      console.log(name);
    };
    p.setDefaultTimeout(28000);
    p.on("pageerror", (err) => {
      throw err;
    });
    p.on("request", (r) => {
      if (r.method() === "POST") console.log("SAM", r.url().split("/").pop());
    });
    await p.goto("http://127.0.0.1:5173");
    await $(".connection-chip--online").waitFor();
    const stop = await record(b, p);
    const tap = async (s) => {
      const item = $(s).first();
      await item.scrollIntoViewIfNeeded();
      await item.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const ring = document.createElement("div");
        Object.assign(ring.style, {
          pointerEvents: "none",
          position: "fixed",
          top: rect.top + rect.height / 2 - 20 + "px",
          left: rect.left + rect.width / 2 - 20 + "px",
          zIndex: "99",
          border: "4px solid white",
          borderRadius: "50%",
          width: "40px",
          height: "40px",
          boxShadow: "0 0 0 2px #006869",
        });
        (el.closest("dialog") || document.body).append(ring);
        ring.animate(
          [{ transform: "scale(.4)" }, { transform: "scale(1.7)", opacity: 0 }],
          { duration: 640 },
        ).onfinish = () => ring.remove();
      });
      await item.click();
    };
    const stand = async () => $(".walker[data-motion=standing]").waitFor();
    await pause(600);
    await tap(".switch button:last-child");
    await $(".terrain").waitFor();
    await stand();
    await pause(660);
    await photo("welcome");
    await pause(1200);
    await tap(".start-mission");
    await pause(1400);
    await tap(".mission-card button");
    await $(".inbound-truck").waitFor();
    await pause(3850);
    await tap(".inbound-truck");
    await pause(700);
    await photo("delay");
    await pause(900);
    await tap(".building");
    await stand();
    await pause(700);
    await photo("warehouse");
    await pause(500);
    await tap(".compare-button");
    await $(".quick-pick").waitFor();
    await stand();
    await pause(840);
    await photo("recommendation");
    await pause(1800);
    await tap(".spare-truck");
    await pause(1500);
    await tap(".cross");
    await tap(".quick-pick .pick:last-child button");
    await stand();
    await pause(650);
    await photo("hold");
    await pause(900);
    await tap(".quick-pick button");
    await stand();
    await pause(1100);
    await tap(".decision-actions button");
    await expect($(".approve-button")).toBeEnabled({ timeout: 20000 });
    await pause(1250);
    await photo("review");
    await pause(1100);
    await tap(".approve-button");
    await $("dialog[open]").waitFor();
    await pause(850);
    await photo("confirmation");
    await pause(1200);
    await tap("dialog[open] .primary-button");
    await $(".scene-spark").waitFor();
    await pause(1450);
    await photo("approval");
    await pause(4100);
    await photo("on-road");
    await pause(4900);
    await photo("summary");
    await tap(".switch button");
    await expect($(".receipt")).toBeVisible();
    await tap(".steps a[href='#review']");
    await pause(1800);
    await photo("operations");
    await stop();
    await click(".switch button:last-child");
    await $(".terrain").waitFor();
    await p.setViewportSize({ width: 390, height: 844 });
    await $(".language select").selectOption("hi");
    await pause(1500);
    await photo("mobile-hi");
    await $(".language select").selectOption("en");
    await pause(500);
    await photo("mobile");
  } finally {
    await b.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
