"use client";

import {
  ArrowUp,
  Brush,
  Eraser,
  ImagePlus,
  LoaderCircle,
  Mic,
  PaintBucket,
  Palette,
  Redo2,
  RotateCcw,
  Sparkles,
  SprayCan,
  Square,
  Trash2,
  Undo2,
  Volume2,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { QuestionRecord } from "@/lib/types";
import { compressCanvas, compressImageFile, IMAGE_ACCEPT } from "@/lib/image-input";
import { fileToDataUrl } from "@/lib/utils";
import { processVoiceEffect } from "@/lib/voice-input";
import { PRICES } from "@/lib/config";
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
  question: Pick<QuestionRecord, "id" | "mode">;
  project?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onSubmit: (payload: AnswerSubmission) => Promise<void>;
  notify: (message: string, type?: "ok" | "error") => void;
}

export function AnswerImage({ src, alt, blur }: { src: string; alt: string; blur?: boolean }) {
  const [revealed, setRevealed] = useState<string | null>(null);
  // eslint-disable-next-line @next/next/no-img-element
  const image = <img alt={alt} src={src} loading="lazy" />;
  if (!blur || revealed === src) return image;
  return (
    <button type="button" className="answer-concealed" onClick={() => setRevealed(src)}>
      {image}
      <span>查看图片</span>
    </button>
  );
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

export function AnswerTools({
  question,
  disabled = false,
  busy = false,
  project = false,
  onSubmit,
  notify,
}: AnswerToolsProps) {
  const props = { disabled, busy, notify, onSubmit, project };
  switch (question.mode) {
    case "normal": return <TextTool key={question.id} {...props} />;
    case "photo": return <PhotoTool key={question.id} {...props} />;
    case "draw": return <DrawTool key={question.id} {...props} />;
    case "voice": return <VoiceTool key={question.id} {...props} />;
  }
}

type ToolProps = Omit<AnswerToolsProps, "question">;

function TextTool({ disabled, busy, onSubmit }: ToolProps) {
  const [text, setText] = useState("");
  const locked = disabled || busy || !text.trim();

  return (
    <form
      className="answer-tool answer-text-tool"
      onSubmit={(event) => {
        event.preventDefault();
        if (!locked) void onSubmit({ text: text.trim() });
      }}
    >
      <textarea
        aria-label="文字回答"
        className="worker-answer-input"
        disabled={disabled || busy}
        maxLength={200}
        onChange={(event) => {
          const input = event.currentTarget;
          setText(input.value);
          input.style.height = "auto";
          input.style.height = input.scrollHeight + "px";
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing ||
              event.nativeEvent.keyCode === 229 || window.matchMedia("(pointer: coarse)").matches) return;
          event.preventDefault();
          if (!event.repeat && !locked) event.currentTarget.form?.requestSubmit();
        }}
        placeholder="输入你的回答…"
        rows={2}
        value={text}
      />
      <div className="answer-tool-actions">
        <span className="tool-hint">请勿透露个人信息</span>
        <span className="tiny-counter">{text.length}/200</span>
        <button className="worker-send" title="发送回答" aria-label="发送回答" disabled={locked} type="submit">
          {busy ? <LoaderCircle className="worker-spin" size={18} /> : <ArrowUp size={20} />}
        </button>
      </div>
    </form>
  );
}

function PhotoTool({ disabled, busy, notify, onSubmit, project }: ToolProps) {
  const [preview, setPreview] = useState<string | null>(null);
  const [blur, setBlur] = useState(false);
  const [processing, setProcessing] = useState(false);
  const locked = disabled || busy || processing;

  async function chooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || locked) return;
    setPreview(null);
    setProcessing(true);
    try {
      setPreview(await compressImageFile(file));
    } catch (error) {
      notify(error instanceof Error ? error.message : "无法处理图片，请重新选择", "error");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="answer-tool">
      {preview ? (
        <div className="photo-preview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="待提交的图片回答" src={preview} />
          {!project && (
            <label className="worker-checkbox">
              <input checked={blur} disabled={locked} onChange={(event) => setBlur(event.target.checked)} type="checkbox" />
              默认模糊显示，点击后查看原图
            </label>
          )}
        </div>
      ) : (
        <label className="photo-drop">
          <ImagePlus size={24} />
          <strong>{processing ? "正在本地压缩…" : "拍摄或选择一张图片"}</strong>
          <span>JPEG、PNG、WebP、GIF 或 AVIF，最大 25 MB</span>
          <span>发送前在本地压缩，动图只保留首帧</span>
          <input aria-label="拍摄或选择图片" accept={IMAGE_ACCEPT} capture="environment" disabled={locked} onChange={chooseImage} type="file" />
        </label>
      )}
      <div className="answer-tool-actions">
        <label className="ghost-btn small file-replace">
          {preview ? "重新选择" : "选择图片"}
          <input accept={IMAGE_ACCEPT} disabled={locked} onChange={chooseImage} type="file" />
        </label>
        <button
          className="pill-btn"
          disabled={locked || !preview}
          onClick={() => preview && void onSubmit({ imageDataUrl: preview, blur })}
          type="button"
        >
          {busy ? "发送中…" : "发送图片"}
        </button>
      </div>
    </div>
  );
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
  const visited = new Uint8Array(stack.length);
  let top = 0;
  function enqueue(index: number) {
    if (visited[index]) return;
    visited[index] = 1;
    stack[top++] = index;
  }
  enqueue(start / 4);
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
    if (px > 0) enqueue(index - 1);
    if (px < width - 1) enqueue(index + 1);
    if (py > 0) enqueue(index - width);
    if (py < height - 1) enqueue(index + width);
  }
  context.putImageData(image, 0, 0);
}

function DrawTool({ disabled, busy, onSubmit, notify }: ToolProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointer = useRef<number | null>(null);
  const lastPointRef = useRef({ x: 0, y: 0 });
  const startedAtRef = useRef<number | null>(null);
  const [tool, setTool] = useState<DrawTool>("brush");
  const [color, setColor] = useState("#111827");
  const [size, setSize] = useState(10);
  const [background, setBackground] = useState<DrawBackground>("white");
  const [hasInk, setHasInk] = useState(false);
  const [undo, setUndo] = useState<ImageData[]>([]);
  const [redo, setRedo] = useState<ImageData[]>([]);
  const locked = disabled || busy;
  const paper = DRAW_BACKGROUNDS.find((item) => item.id === background)?.color;

  function pointFromEvent(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.min(canvas.width - 1, Math.max(0, ((event.clientX - rect.left) / rect.width) * canvas.width)),
      y: Math.min(canvas.height - 1, Math.max(0, ((event.clientY - rect.top) / rect.height) * canvas.height)),
    };
  }

  function snapshot(context: CanvasRenderingContext2D) {
    return context.getImageData(0, 0, context.canvas.width, context.canvas.height);
  }

  function remember(context: CanvasRenderingContext2D) {
    const frame = snapshot(context);
    setUndo((frames) => [...frames, frame].slice(-20));
    setRedo([]);
  }

  function updateInk(frame: ImageData) {
    setHasInk(new Uint32Array(frame.data.buffer).some((pixel) => pixel !== 0));
  }

  function step(forward: boolean) {
    const context = canvasRef.current?.getContext("2d");
    const frame = (forward ? redo : undo).at(-1);
    if (!context || !frame || locked || pointer.current !== null) return;
    const current = snapshot(context);
    if (forward) {
      setUndo([...undo, current]);
      setRedo(redo.slice(0, -1));
    } else {
      setRedo([...redo, current]);
      setUndo(undo.slice(0, -1));
    }
    context.putImageData(frame, 0, 0);
    updateInk(frame);
  }

  function beginDrawing(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (locked || pointer.current !== null || !event.isPrimary || event.button !== 0) return;
    const canvas = event.currentTarget;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    const point = pointFromEvent(event);
    startedAtRef.current ??= Date.now();
    remember(context);
    if (tool === "fill") {
      floodFill(canvas, point.x, point.y, color);
      setHasInk(true);
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    pointer.current = event.pointerId;
    lastPointRef.current = point;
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
      context.globalCompositeOperation = "destination-out";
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
    if (pointer.current !== event.pointerId || locked) return;
    const context = canvasRef.current?.getContext("2d");
    if (!context) return;
    const point = pointFromEvent(event);
    drawSegment(context, lastPointRef.current, point);
    lastPointRef.current = point;
  }

  function endDrawing(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (pointer.current !== event.pointerId) return;
    pointer.current = null;
    const context = event.currentTarget.getContext("2d");
    if (context) updateInk(snapshot(context));
  }

  function submitDrawing() {
    const canvas = canvasRef.current;
    if (!canvas || locked || !hasInk || pointer.current !== null) return;
    const output = document.createElement("canvas");
    output.width = output.height = 512;
    const context = output.getContext("2d");
    if (!context) return;
    if (paper) {
      context.fillStyle = paper;
      context.fillRect(0, 0, 512, 512);
    }
    context.imageSmoothingQuality = "high";
    context.drawImage(canvas, 0, 0, 512, 512);
    try {
      void onSubmit({
        imageDataUrl: compressCanvas(output),
        drawMs: Math.min(360_000, Date.now() - (startedAtRef.current ?? Date.now())),
      });
    } catch {
      notify("画作压缩失败，请重试", "error");
    }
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
            style={paper ? { background: paper } : undefined}
            onLostPointerCapture={endDrawing}
            width={720}
          />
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
                  disabled={locked}
                  key={value}
                  onClick={() => {
                    setColor(value);
                    if (tool === "eraser") setTool("brush");
                  }}
                  style={{ background: value }}
                  type="button"
                />
              ))}
              <label
                className={DRAW_COLORS.includes(color) ? "draw-color-picker" : "draw-color-picker active"}
                style={{ background: DRAW_COLORS.includes(color) ? undefined : color }}
                title="自定义颜色"
              >
                <Sparkles size={13} />
                <input
                  aria-label="自定义画笔颜色"
                  disabled={locked}
                  onChange={(event) => {
                    setColor(event.target.value);
                    if (tool === "eraser") setTool("brush");
                  }}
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
              disabled={locked}
              max={48}
              min={2}
              onChange={(event) => setSize(Number(event.target.value))}
              type="range"
              value={size}
            />
          </div>

          <div className="draw-group">
            <span className="tiny-label">画布背景</span>
            <div className="draw-backgrounds">
              {DRAW_BACKGROUNDS.map((item) => (
                <button
                  aria-pressed={background === item.id}
                  disabled={disabled || busy}
                  key={item.id}
                  onClick={() => {
                    setBackground(item.id);
                    if (item.color === color) setColor(color === "#ffffff" ? "#111827" : "#ffffff");
                  }}
                  type="button"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="draw-actions">
            <button
              disabled={locked || undo.length === 0}
              onClick={() => step(false)}
              type="button"
            >
              <Undo2 size={15} />
              撤销
            </button>
            <button
              disabled={locked || redo.length === 0}
              onClick={() => step(true)}
              type="button"
            >
              <Redo2 size={15} />
              重做
            </button>
            <button
              disabled={locked || !hasInk}
              onClick={() => {
                const context = canvasRef.current?.getContext("2d");
                if (!context || pointer.current !== null) return;
                remember(context);
                context.clearRect(0, 0, context.canvas.width, context.canvas.height);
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
        <span className="tool-hint">{hasInk ? "512 × 512 像素" : "请在画布上作画"}</span>
        <button
          className="pill-btn"
          disabled={disabled || busy || !hasInk}
          onClick={submitDrawing}
          type="button"
        >
          {busy ? "发送中…" : "发送绘画"}
        </button>
      </div>
    </div>
  );
}

function VoiceTool({ disabled, busy, notify, onSubmit, project }: ToolProps) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [original, setOriginal] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<Blob | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [effect, setEffect] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const attemptRef = useRef(0);
  const blocked = !!(disabled || busy);

  useEffect(() => {
    const audio = audioRef.current;
    if (!preview || !audio) return;
    const url = URL.createObjectURL(preview);
    audio.src = url;
    return () => URL.revokeObjectURL(url);
  }, [preview]);

  useEffect(() => {
    // On minimization, finish an active recording and cancel pending permission requests.
    if (!blocked) return;
    attemptRef.current++;
    audioRef.current?.pause();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, [blocked]);

  useEffect(() => {
    return () => {
      attemptRef.current = -1;
      const recorder = recorderRef.current;
      if (!recorder) return;
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
      recorder.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    const recorder = recorderRef.current;
    if (!recording || !recorder) return;
    const started = performance.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.min(30, (performance.now() - started) / 1000));
    }, 100);
    const limit = window.setTimeout(() => {
      if (recorder.state !== "inactive") recorder.stop();
    }, 30_000);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(limit);
    };
  }, [recording]);

  async function beginRecording() {
    if (blocked || processing || requesting || recorderRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      notify("当前浏览器不支持录音", "error");
      return;
    }
    setRequesting(true);
    audioRef.current?.pause();
    const attempt = ++attemptRef.current;
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (attempt !== attemptRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const mimeType = candidates.find((value) => MediaRecorder.isTypeSupported(value));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      const started = performance.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        recorderRef.current = null;
        recorder.stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        setElapsed(Math.min(30, (performance.now() - started) / 1000));
        const blob = new Blob(chunks, {
          type: recorder.mimeType || chunks[0]?.type || "audio/webm",
        });
        if (blob.size < 200) {
          notify("录音时间太短，请重新录制", "error");
          return;
        }
        setProcessing(true);
        try {
          const compressed = await processVoiceEffect(blob, 0);
          setOriginal(blob);
          setPreview(compressed);
        } catch {
          notify("语音压缩失败，请重新录制", "error");
        } finally {
          setProcessing(false);
        }
      };
      recorder.start();
      setOriginal(null);
      setPreview(null);
      setElapsed(0);
      setEffect(0);
      setRecording(true);
    } catch (error) {
      recorderRef.current = null;
      stream?.getTracks().forEach((track) => track.stop());
      if (attempt !== attemptRef.current) return;
      notify(
        error instanceof DOMException && error.name === "NotAllowedError"
          ? "请允许使用麦克风后再试"
          : "无法启动录音，请检查麦克风",
        "error",
      );
    } finally {
      setRequesting(false);
    }
  }

  function stopRecording() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }

  async function chooseEffect(next: number) {
    if (!original || blocked || processing || effect === next) return;
    setProcessing(true);
    try {
      const processed = await processVoiceEffect(original, next);
      setPreview(processed);
      setEffect(next);
    } catch {
      notify("无法处理这个变声效果，已保留当前声音", "error");
    } finally {
      setProcessing(false);
    }
  }

  async function submitVoice() {
    if (!preview || processing || blocked || requesting || recording) return;
    const attempt = attemptRef.current;
    setProcessing(true);
    try {
      const dataUrl = await fileToDataUrl(preview);
      if (attempt !== attemptRef.current) return;
      const duration = audioRef.current?.duration;
      await onSubmit({
        audioDataUrl: dataUrl,
        voiceEffect: effect,
        durationSecs: Math.max(1, Math.round(duration && Number.isFinite(duration) ? duration : elapsed)),
      });
    } catch {
      notify("语音发送失败，请重试", "error");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="answer-tool voice-tool">
      {preview ? (
        <>
          <div className="voice-preview">
            <Volume2 size={18} />
            <audio ref={audioRef} aria-label="试听录音" controls preload="metadata" />
          </div>
          <div className="row between voice-effect-head">
            <span className="tiny-label">{processing && !busy ? "正在处理…" : "声音效果"}</span>
            {!project && <span>{effect ? "发送消耗" : "变声需"} {PRICES.voiceEffect} 算力</span>}
          </div>
          <div className="voice-effects">
            {VOICE_EFFECTS.map((label, index) => (
              <button
                aria-pressed={effect === index}
                className="effect-chip"
                disabled={blocked || processing || requesting}
                key={label}
                onClick={() => void chooseEffect(index)}
                type="button"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="answer-tool-actions">
            <button className="ghost-btn" disabled={blocked || processing || requesting} onClick={() => void beginRecording()} type="button">
              <RotateCcw size={16} />重录
            </button>
            <button className="pill-btn" disabled={blocked || processing || requesting} onClick={() => void submitVoice()} type="button">
              {busy ? "发送中…" : "发送语音"}
            </button>
          </div>
        </>
      ) : (
        <div className="voice-stage">
          <button
            aria-label={recording ? "停止录音" : "开始录音"}
            className={recording ? "record-button recording" : "record-button"}
            disabled={blocked || requesting || processing}
            onClick={() => recording ? stopRecording() : void beginRecording()}
            type="button"
          >
            {recording ? <Square fill="currentColor" size={18} /> : <Mic size={22} />}
          </button>
          <div className="voice-stage-copy">
            <strong>{recording ? "正在录音" : requesting ? "正在连接麦克风…" : processing ? "正在本地压缩…" : "点击麦克风开始录音"}</strong>
            <span>{recording ? elapsed.toFixed(1) + " 秒 / 30 秒" : "最多 30 秒，发送前可以试听"}</span>
          </div>
        </div>
      )}
    </div>
  );
}
