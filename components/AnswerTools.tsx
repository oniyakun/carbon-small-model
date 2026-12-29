"use client";

import {
  Brush,
  Camera,
  Eraser,
  ImagePlus,
  LoaderCircle,
  Mic,
  PaintBucket,
  Palette,
  Play,
  Redo2,
  RotateCcw,
  Send,
  Sparkles,
  SprayCan,
  Square,
  Trash2,
  Undo2,
  Volume2,
  WandSparkles,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { QuestionRecord } from "@/lib/types";
import { fileToDataUrl } from "@/lib/utils";
import "./worker.css";

export interface AnswerSubmission {
  text?: string;
  imageDataUrl?: string;
  audioDataUrl?: string;
  speechText?: string;
  voiceEffect?: number;
  durationSecs?: number;
  drawMs?: number;
  blur?: boolean;
  auto?: boolean;
}

interface AnswerToolsProps {
  question: QuestionRecord;
  disabled?: boolean;
  busy?: boolean;
  onSubmit: (payload: AnswerSubmission) => Promise<void>;
  notify: (message: string, type?: "ok" | "error") => void;
}

const VOICE_EFFECTS = [
  "原声",
  "机器人",
  "高音",
  "低音",
  "外星人",
  "电台",
  "双声",
  "故障 AI",
];

const DRAW_COLORS = [
  "#111827",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#ffffff",
];

const DRAW_BACKGROUNDS = [
  { id: "transparent", label: "透明", color: null },
  { id: "white", label: "白色", color: "#ffffff" },
  { id: "black", label: "黑色", color: "#111827" },
] as const;

type DrawBackground = (typeof DRAW_BACKGROUNDS)[number]["id"];
type DrawTool = "brush" | "marker" | "spray" | "eraser" | "fill";

async function imageFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("请选择图片文件");
  if (file.size > 25 * 1024 * 1024) throw new Error("图片不能超过 25MB");

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    bitmap = await createImageBitmap(file);
  }

  const longest = Math.max(bitmap.width, bitmap.height);
  const scale = Math.min(1, 1024 / longest);
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("当前浏览器无法处理图片");
  }
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  let quality = 0.86;
  let result = canvas.toDataURL("image/jpeg", quality);
  while (result.length > 5_800_000 && quality > 0.38) {
    quality -= 0.1;
    result = canvas.toDataURL("image/jpeg", quality);
  }
  if (result.length > 6_200_000) throw new Error("压缩后的图片仍然过大，请换一张");
  return result;
}

function writeAscii(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}

function encodeMonoWav(buffer: AudioBuffer) {
  const sampleRate = buffer.sampleRate;
  const samples = buffer.getChannelData(0);
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]));
    view.setInt16(offset, sample < 0 ? sample * 32768 : sample * 32767, true);
    offset += 2;
  }
  return new Blob([bytes], { type: "audio/wav" });
}

async function processVoiceEffect(blob: Blob, effect: number) {
  if (effect === 0) return blob;
  const AudioContextClass =
    window.AudioContext ??
    (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return blob;

  const context = new AudioContextClass();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const rates: Record<number, number> = {
      2: 1.28,
      3: 0.78,
      4: 1.48,
      5: 1,
      6: 1,
      7: 0.58,
    };
    const rate = rates[effect] ?? 1;
    const outputLength = Math.max(1, Math.ceil(decoded.length / rate));
    const offline = new OfflineAudioContext(1, outputLength, decoded.sampleRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.playbackRate.value = rate;

    if (effect === 1) {
      const carrier = offline.createGain();
      carrier.gain.value = 0.62;
      const oscillator = offline.createOscillator();
      oscillator.type = "sine";
      oscillator.frequency.value = 58;
      const depth = offline.createGain();
      depth.gain.value = 0.34;
      oscillator.connect(depth);
      depth.connect(carrier.gain);
      source.connect(carrier);
      carrier.connect(offline.destination);
      oscillator.start();
    } else if (effect === 4) {
      const filter = offline.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 2100;
      filter.Q.value = 1.2;
      source.connect(filter);
      filter.connect(offline.destination);
    } else if (effect === 5) {
      const filter = offline.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1450;
      filter.Q.value = 2.4;
      const compressor = offline.createDynamicsCompressor();
      source.connect(filter);
      filter.connect(compressor);
      compressor.connect(offline.destination);
    } else if (effect === 6) {
      const delay = offline.createDelay(0.1);
      delay.delayTime.value = 0.032;
      source.connect(offline.destination);
      source.connect(delay);
      delay.connect(offline.destination);
    } else if (effect === 7) {
      const delay = offline.createDelay(0.2);
      delay.delayTime.value = 0.11;
      const feedback = offline.createGain();
      feedback.gain.value = 0.41;
      const filter = offline.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 1800;
      source.connect(offline.destination);
      source.connect(filter);
      filter.connect(delay);
      delay.connect(feedback);
      feedback.connect(delay);
      delay.connect(offline.destination);
    } else {
      source.connect(offline.destination);
    }

    source.start(0);
    const rendered = await offline.startRendering();
    return encodeMonoWav(rendered);
  } catch {
    return blob;
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function audioBlobDuration(blob: Blob): Promise<number> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<number>((resolve) => {
      const audio = new Audio();
      audio.preload = "metadata";
      const finish = (duration: number) => resolve(Number.isFinite(duration) ? duration : 0);
      audio.onloadedmetadata = () => finish(audio.duration);
      audio.onerror = () => finish(0);
      audio.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function AnswerTools({
  question,
  disabled = false,
  busy = false,
  onSubmit,
  notify,
}: AnswerToolsProps) {
  if (question.mode === "normal") {
    return (
      <TextTool
        key={question.id}
        disabled={disabled}
        busy={busy}
        onSubmit={onSubmit}
      />
    );
  }
  if (question.mode === "photo") {
    return (
      <PhotoTool
        key={question.id}
        disabled={disabled}
        busy={busy}
        onSubmit={onSubmit}
        notify={notify}
      />
    );
  }
  if (question.mode === "draw") {
    return (
      <DrawTool
        key={question.id}
        disabled={disabled}
        busy={busy}
        onSubmit={onSubmit}
        notify={notify}
      />
    );
  }
  if (question.mode === "voice") {
    return (
      <VoiceTool
        key={question.id}
        disabled={disabled}
        busy={busy}
        onSubmit={onSubmit}
        notify={notify}
      />
    );
  }
  return null;
}

function TextTool({
  disabled,
  busy,
  onSubmit,
}: Pick<AnswerToolsProps, "disabled" | "busy" | "onSubmit">) {
  const [text, setText] = useState("");
  return (
    <form
      className="answer-tool"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() && !busy && !disabled) void onSubmit({ text: text.trim() });
      }}
    >
      <div className="answer-tool-head">
        <div>
          <span className="tool-kicker">文字模型输出</span>
          <h3>认真回答，别让对方发现你是硅基卧底</h3>
        </div>
        <span className="tiny-counter">{text.length}/200</span>
      </div>
      <textarea
        aria-label="文字回答"
        className="textarea worker-answer-input"
        disabled={disabled || busy}
        maxLength={200}
        onChange={(event) => setText(event.target.value.slice(0, 200))}
        placeholder="输入你的回答…"
        rows={5}
        value={text}
      />
      <div className="answer-tool-actions">
        <span className="tool-hint">回答最多 200 字，请勿泄露个人隐私。</span>
        <button className="pill-btn" disabled={disabled || busy || !text.trim()} type="submit">
          {busy ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}
          {busy ? "模型正在输出…" : "提交模型输出"}
        </button>
      </div>
    </form>
  );
}

function PhotoTool({
  disabled,
  busy,
  notify,
  onSubmit,
}: Pick<AnswerToolsProps, "disabled" | "busy" | "notify" | "onSubmit">) {
  const [preview, setPreview] = useState<string | null>(null);
  const [blur, setBlur] = useState(false);
  const [processing, setProcessing] = useState(false);

  async function chooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setProcessing(true);
    try {
      setPreview(await imageFileToDataUrl(file));
    } catch (error) {
      notify(error instanceof Error ? error.message : "图片处理失败", "error");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="answer-tool">
      <div className="answer-tool-head">
        <div>
          <span className="tool-kicker">视觉模型输出</span>
          <h3>用一张真实照片回答对方</h3>
        </div>
        <Camera size={22} />
      </div>
      {preview ? (
        <div className="photo-preview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="待提交的图片回答" src={preview} />
          <label className="check-row photo-blur">
            <input
              checked={blur}
              disabled={disabled || busy}
              onChange={(event) => setBlur(event.target.checked)}
              type="checkbox"
            />
            提交后先模糊显示，由对方主动揭晓
          </label>
        </div>
      ) : (
        <label className="photo-drop">
          <ImagePlus size={30} />
          <strong>{processing ? "正在压缩与移除位置信息…" : "选择或拍摄一张照片"}</strong>
          <span>最长边自动压缩至 1024px，不上传 EXIF 位置信息</span>
          <input
            accept="image/*"
            capture="environment"
            disabled={disabled || busy || processing}
            onChange={chooseImage}
            type="file"
          />
        </label>
      )}
      <div className="answer-tool-actions">
        <label className="ghost-btn small file-replace">
          <RotateCcw size={14} />
          {preview ? "重新选择" : "选择图片"}
          <input
            accept="image/*"
            disabled={disabled || busy || processing}
            onChange={chooseImage}
            type="file"
          />
        </label>
        <button
          className="pill-btn"
          disabled={disabled || busy || processing || !preview}
          onClick={() => preview && void onSubmit({ imageDataUrl: preview, blur })}
          type="button"
        >
          {busy ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}
          {busy ? "正在上传…" : "提交照片输出"}
        </button>
      </div>
    </div>
  );
}

interface DrawHistoryState {
  undo: string[];
  redo: string[];
}

function restoreCanvas(canvas: HTMLCanvasElement, dataUrl: string) {
  return new Promise<void>((resolve) => {
    const image = new Image();
    image.onload = () => {
      const context = canvas.getContext("2d");
      if (context) {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
      }
      resolve();
    };
    image.onerror = () => resolve();
    image.src = dataUrl;
  });
}

function floodFill(canvas: HTMLCanvasElement, x: number, y: number, hex: string) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const width = canvas.width;
  const height = canvas.height;
  const start = (Math.floor(y) * width + Math.floor(x)) * 4;
  const target = [data[start], data[start + 1], data[start + 2], data[start + 3]];
  const color = hex.replace("#", "");
  const fill = [
    Number.parseInt(color.slice(0, 2), 16),
    Number.parseInt(color.slice(2, 4), 16),
    Number.parseInt(color.slice(4, 6), 16),
    255,
  ];
  if (target.every((value, index) => value === fill[index])) return;
  const tolerance = 24;
  const matches = (offset: number) =>
    Math.abs(data[offset] - target[0]) <= tolerance &&
    Math.abs(data[offset + 1] - target[1]) <= tolerance &&
    Math.abs(data[offset + 2] - target[2]) <= tolerance &&
    Math.abs(data[offset + 3] - target[3]) <= tolerance;
  const stack = new Int32Array(width * height);
  let top = 0;
  stack[top++] = Math.floor(y) * width + Math.floor(x);
  while (top > 0) {
    const index = stack[--top];
    const offset = index * 4;
    if (!matches(offset)) continue;
    data[offset] = fill[0];
    data[offset + 1] = fill[1];
    data[offset + 2] = fill[2];
    data[offset + 3] = fill[3];
    const px = index % width;
    const py = Math.floor(index / width);
    if (px > 0) stack[top++] = index - 1;
    if (px < width - 1) stack[top++] = index + 1;
    if (py > 0) stack[top++] = index - width;
    if (py < height - 1) stack[top++] = index + width;
  }
  context.putImageData(image, 0, 0);
}

function DrawTool({
  disabled,
  busy,
  notify,
  onSubmit,
}: Pick<AnswerToolsProps, "disabled" | "busy" | "notify" | "onSubmit">) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef({ x: 0, y: 0 });
  const beforeRef = useRef<string | null>(null);
  const startedAtRef = useRef(Date.now());
  const strokesRef = useRef(0);
  const [tool, setTool] = useState<DrawTool>("brush");
  const [color, setColor] = useState("#111827");
  const [size, setSize] = useState(10);
  const [background, setBackground] = useState<DrawBackground>("white");
  const [history, setHistory] = useState<DrawHistoryState>({ undo: [], redo: [] });
  const [hasInk, setHasInk] = useState(false);

  function paintBackground(canvas: HTMLCanvasElement, next: DrawBackground) {
    const context = canvas.getContext("2d");
    if (!context) return;
    context.save();
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = 1;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const selected = DRAW_BACKGROUNDS.find((item) => item.id === next);
    if (selected?.color) {
      context.fillStyle = selected.color;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.restore();
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    paintBackground(canvas, background);
    setHistory({ undo: [], redo: [] });
    setHasInk(false);
    startedAtRef.current = Date.now();
    strokesRef.current = 0;
  }, [background]);

  function pointFromEvent(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function pushUndo(snapshot: string) {
    setHistory((current) => ({
      undo: [...current.undo, snapshot].slice(-20),
      redo: [],
    }));
  }

  function beginDrawing(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (disabled || busy) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointFromEvent(event);
    beforeRef.current = canvas.toDataURL("image/png");
    drawingRef.current = true;
    lastPointRef.current = point;
    const context = canvas.getContext("2d");
    if (!context) return;

    if (tool === "fill") {
      floodFill(canvas, point.x, point.y, color);
      drawingRef.current = false;
      if (beforeRef.current) pushUndo(beforeRef.current);
      strokesRef.current += 1;
      setHasInk(true);
      return;
    }

    drawSegment(context, point, point);
  }

  function drawSegment(
    context: CanvasRenderingContext2D,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ) {
    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = color;
    context.fillStyle = color;
    if (tool === "eraser") {
      context.globalCompositeOperation =
        background === "transparent" ? "destination-out" : "source-over";
      context.strokeStyle = DRAW_BACKGROUNDS.find((item) => item.id === background)?.color ?? "#ffffff";
      context.lineWidth = Math.max(8, size * 1.8);
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
    } else if (tool === "marker") {
      context.globalAlpha = 0.27;
      context.lineWidth = Math.max(6, size * 2.1);
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
    } else if (tool === "spray") {
      const radius = Math.max(10, size * 2);
      const count = Math.max(12, Math.round(size * 2.2));
      for (let index = 0; index < count; index += 1) {
        const angle = Math.random() * Math.PI * 2;
        const distance = Math.sqrt(Math.random()) * radius;
        context.globalAlpha = 0.16 + Math.random() * 0.3;
        context.beginPath();
        context.arc(
          to.x + Math.cos(angle) * distance,
          to.y + Math.sin(angle) * distance,
          Math.max(0.6, size * 0.09),
          0,
          Math.PI * 2,
        );
        context.fill();
      }
    } else {
      context.lineWidth = size;
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
      context.stroke();
    }
    context.restore();
  }

  function moveDrawing(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || disabled || busy) return;
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    const point = pointFromEvent(event);
    drawSegment(context, lastPointRef.current, point);
    lastPointRef.current = point;
  }

  function endDrawing(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already have been released by the browser.
    }
    if (beforeRef.current) pushUndo(beforeRef.current);
    strokesRef.current += 1;
    setHasInk(true);
  }

  async function undo() {
    const canvas = canvasRef.current;
    const snapshot = history.undo.at(-1);
    if (!canvas || !snapshot || disabled || busy) return;
    const current = canvas.toDataURL("image/png");
    await restoreCanvas(canvas, snapshot);
    setHistory((state) => ({
      undo: state.undo.slice(0, -1),
      redo: [...state.redo, current].slice(-20),
    }));
  }

  async function redo() {
    const canvas = canvasRef.current;
    const snapshot = history.redo.at(-1);
    if (!canvas || !snapshot || disabled || busy) return;
    const current = canvas.toDataURL("image/png");
    await restoreCanvas(canvas, snapshot);
    setHistory((state) => ({
      undo: [...state.undo, current].slice(-20),
      redo: state.redo.slice(0, -1),
    }));
  }

  function submitDrawing() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!hasInk || strokesRef.current < 1) {
      notify("画布还是空的，先画点什么吧", "error");
      return;
    }
    const output = document.createElement("canvas");
    output.width = 512;
    output.height = 512;
    const context = output.getContext("2d");
    if (!context) return;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(canvas, 0, 0, 512, 512);
    void onSubmit({
      imageDataUrl: output.toDataURL("image/png"),
      drawMs: Math.min(360_000, Date.now() - startedAtRef.current),
    });
  }

  const tools: Array<{ id: DrawTool; label: string; icon: typeof Brush }> = [
    { id: "brush", label: "画笔", icon: Brush },
    { id: "marker", label: "马克笔", icon: Palette },
    { id: "spray", label: "喷枪", icon: SprayCan },
    { id: "eraser", label: "橡皮", icon: Eraser },
    { id: "fill", label: "油漆桶", icon: PaintBucket },
  ];

  return (
    <div className="answer-tool draw-tool">
      <div className="answer-tool-head">
        <div>
          <span className="tool-kicker">绘画模型输出</span>
          <h3>拿起画笔，现场完成作品</h3>
        </div>
        <span className="tiny-counter">720 × 720</span>
      </div>

      <div className="draw-layout">
        <div className="draw-canvas-shell">
          <canvas
            aria-label="绘画画布"
            className="draw-canvas"
            height={720}
            onPointerCancel={endDrawing}
            onPointerDown={beginDrawing}
            onPointerMove={moveDrawing}
            onPointerUp={endDrawing}
            ref={canvasRef}
            style={{ touchAction: "none" }}
            width={720}
          />
          <div className="draw-canvas-foot">
            <span>透明区域会按 PNG 保留</span>
            <span>{hasInk ? "已有笔迹" : "等待第一笔"}</span>
          </div>
        </div>

        <div className="draw-sidebar">
          <div className="draw-group">
            <span className="tiny-label">工具</span>
            <div className="draw-tool-grid">
              {tools.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    aria-label={item.label}
                    aria-pressed={tool === item.id}
                    className="draw-tool-btn"
                    disabled={disabled || busy}
                    key={item.id}
                    onClick={() => setTool(item.id)}
                    title={item.label}
                    type="button"
                  >
                    <Icon size={17} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="draw-group">
            <span className="tiny-label">颜色</span>
            <div className="draw-colors">
              {DRAW_COLORS.map((value) => (
                <button
                  aria-label={`颜色 ${value}`}
                  aria-pressed={color === value}
                  className="draw-color"
                  key={value}
                  onClick={() => {
                    setColor(value);
                    if (tool === "eraser" || tool === "fill") setTool("brush");
                  }}
                  style={{ background: value }}
                  type="button"
                />
              ))}
              <label className="draw-color-picker" title="自定义颜色">
                <Sparkles size={13} />
                <input
                  aria-label="自定义画笔颜色"
                  onChange={(event) => setColor(event.target.value)}
                  type="color"
                  value={color}
                />
              </label>
            </div>
          </div>

          <div className="draw-group">
            <div className="row between">
              <span className="tiny-label">粗细</span>
              <span className="tiny-counter">{size}px</span>
            </div>
            <input
              aria-label="画笔粗细"
              className="range"
              max={48}
              min={2}
              onChange={(event) => setSize(Number(event.target.value))}
              type="range"
              value={size}
            />
          </div>

          <div className="draw-group">
            <span className="tiny-label">画布背景</span>
            <div className="segmented draw-backgrounds">
              {DRAW_BACKGROUNDS.map((item) => (
                <button
                  aria-pressed={background === item.id}
                  disabled={disabled || busy}
                  key={item.id}
                  onClick={() => setBackground(item.id)}
                  type="button"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="draw-actions">
            <button
              className="ghost-btn small"
              disabled={disabled || busy || history.undo.length === 0}
              onClick={() => void undo()}
              type="button"
            >
              <Undo2 size={15} />
              撤销
            </button>
            <button
              className="ghost-btn small"
              disabled={disabled || busy || history.redo.length === 0}
              onClick={() => void redo()}
              type="button"
            >
              <Redo2 size={15} />
              重做
            </button>
            <button
              className="ghost-btn small"
              disabled={disabled || busy}
              onClick={() => {
                const canvas = canvasRef.current;
                if (!canvas) return;
                const snapshot = canvas.toDataURL("image/png");
                paintBackground(canvas, background);
                pushUndo(snapshot);
                setHasInk(false);
              }}
              type="button"
            >
              <Trash2 size={15} />
              清空
            </button>
          </div>
        </div>
      </div>

      <div className="answer-tool-actions">
        <span className="tool-hint">作品将导出为 512 × 512 PNG。</span>
        <button
          className="pill-btn"
          disabled={disabled || busy || !hasInk}
          onClick={submitDrawing}
          type="button"
        >
          {busy ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}
          {busy ? "正在上传画作…" : "提交绘画输出"}
        </button>
      </div>
    </div>
  );
}

function VoiceTool({
  disabled,
  busy,
  notify,
  onSubmit,
}: Pick<AnswerToolsProps, "disabled" | "busy" | "notify" | "onSubmit">) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [effect, setEffect] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [duration, setDuration] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const limitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  function clearTimers() {
    if (timerRef.current) clearInterval(timerRef.current);
    if (limitRef.current) clearTimeout(limitRef.current);
    timerRef.current = null;
    limitRef.current = null;
  }

  function stopStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  function replacePreviewUrl(next: string | null) {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = next;
    setPreviewUrl(next);
  }

  useEffect(() => {
    return () => {
      clearTimers();
      stopStream();
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  async function beginRecording() {
    if (disabled || busy) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      notify("当前浏览器不支持录音，请更换现代浏览器", "error");
      return;
    }
    try {
      stopStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;
      chunksRef.current = [];
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const mimeType = candidates.find((value) => MediaRecorder.isTypeSupported(value));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        clearTimers();
        stopStream();
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || chunksRef.current[0]?.type || "audio/webm",
        });
        if (blob.size < 200) {
          notify("录音时间太短，请重新录制", "error");
          return;
        }
        setRecordedBlob(blob);
        setEffect(0);
        replacePreviewUrl(URL.createObjectURL(blob));
        void audioBlobDuration(blob).then(setDuration);
      };
      recorder.start(120);
      setRecordedBlob(null);
      replacePreviewUrl(null);
      setElapsed(0);
      setDuration(0);
      setEffect(0);
      setRecording(true);
      timerRef.current = setInterval(() => {
        setElapsed((current) => Math.min(30, Number((current + 0.1).toFixed(1))));
      }, 100);
      limitRef.current = setTimeout(() => {
        if (recorder.state !== "inactive") recorder.stop();
        setRecording(false);
      }, 30_000);
    } catch (error) {
      stopStream();
      notify(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "没有麦克风权限，请在浏览器设置中允许后重试"
          : "无法启动录音，请检查麦克风",
        "error",
      );
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    clearTimers();
    if (recorder && recorder.state !== "inactive") recorder.stop();
    setRecording(false);
  }

  async function chooseEffect(nextEffect: number) {
    setEffect(nextEffect);
    if (!recordedBlob) return;
    setProcessing(true);
    try {
      const processed = await processVoiceEffect(recordedBlob, nextEffect);
      replacePreviewUrl(URL.createObjectURL(processed));
      setDuration(await audioBlobDuration(processed));
    } catch {
      notify("变声预览失败，提交时将使用原声", "error");
    } finally {
      setProcessing(false);
    }
  }

  async function submitVoice() {
    if (!recordedBlob) return;
    setProcessing(true);
    try {
      const processed = await processVoiceEffect(recordedBlob, effect);
      const dataUrl = await fileToDataUrl(processed);
      if (dataUrl.length > 6_000_000) {
        notify("语音文件过大，请重新录制更短的一段", "error");
        return;
      }
      await onSubmit({
        audioDataUrl: dataUrl,
        voiceEffect: effect,
        durationSecs: duration || elapsed,
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : "语音处理失败", "error");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="answer-tool voice-tool">
      <div className="answer-tool-head">
        <div>
          <span className="tool-kicker">语音模型输出</span>
          <h3>录一段不超过 30 秒的语音</h3>
        </div>
        <Mic size={22} />
      </div>

      <div className="voice-stage">
        <button
          aria-label={recording ? "停止录音" : "开始录音"}
          className={`record-button ${recording ? "recording" : ""}`}
          disabled={disabled || busy || processing}
          onClick={() => (recording ? stopRecording() : void beginRecording())}
          type="button"
        >
          {recording ? <Square fill="currentColor" size={23} /> : <Mic size={26} />}
        </button>
        <div className="voice-stage-copy">
          <strong>{recording ? "正在录音…" : recordedBlob ? "录音已完成" : "点击开始录音"}</strong>
          <span>
            {recording
              ? `${elapsed.toFixed(1)} 秒 / 最多 30 秒`
              : recordedBlob
                ? `时长 ${duration.toFixed(1)} 秒，可选择变声效果`
                : "录音只会在你主动提交后上传"}
          </span>
        </div>
        {recording && <span className="recording-wave" aria-hidden="true" />}
      </div>

      {previewUrl && (
        <div className="voice-preview">
          <Volume2 size={18} />
          <audio controls key={previewUrl} preload="metadata" src={previewUrl}>
            你的浏览器不支持音频预览。
          </audio>
        </div>
      )}

      <div>
        <div className="row between voice-effect-head">
          <span className="tiny-label">声音效果</span>
          {effect > 0 && <span className="effect-cost">提交后消耗 5 算力</span>}
        </div>
        <div className="voice-effects">
          {VOICE_EFFECTS.map((label, index) => (
            <button
              aria-pressed={effect === index}
              className="effect-chip"
              disabled={disabled || busy || !recordedBlob || processing}
              key={label}
              onClick={() => void chooseEffect(index)}
              type="button"
            >
              {index === 0 ? (
                <Play size={13} />
              ) : (
                <WandSparkles size={13} />
              )}
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="answer-tool-actions">
        <span className="tool-hint">
          {processing ? "正在处理声音…" : "请确认环境安静、发音清晰。"}
        </span>
        <div className="row">
          {recordedBlob && !recording && (
            <button
              className="ghost-btn"
              disabled={disabled || busy || processing}
              onClick={() => void beginRecording()}
              type="button"
            >
              <RotateCcw size={16} />
              重录
            </button>
          )}
          <button
            className="pill-btn"
            disabled={disabled || busy || processing || recording || !recordedBlob}
            onClick={() => void submitVoice()}
            type="button"
          >
            {busy || processing ? (
              <LoaderCircle className="spin" size={17} />
            ) : (
              <Send size={17} />
            )}
            {busy ? "正在上传…" : "提交语音输出"}
          </button>
        </div>
      </div>
    </div>
  );
}

