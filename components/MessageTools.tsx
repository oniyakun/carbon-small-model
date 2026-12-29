"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ClipboardEvent, type ComponentPropsWithRef } from "react";
import { Brush, Check, ChevronDown, Image as ImageIcon, ImagePlus, LoaderCircle, MessageCircle, Mic, X } from "lucide-react";
import type { DeviceRow, PromptContent, ReplyPreference } from "@/lib/types";
import { preferenceNames, type Attachment } from "@/lib/messages";
import { clipboardFiles, compressImageFile } from "@/lib/image-input";
import { AnswerImage, AnswerTools } from "./AnswerTools";
import { AnchoredPanel } from "./AnchoredPanel";
import type { PageProps } from "./SecondaryUi";
import { Modal } from "./Ui";

export function AttachmentPreview({ file, remove, disabled }: {
  file?: Attachment; remove: () => void; disabled?: boolean;
}) {
  if (!file?.audioDataUrl && !file?.imageDataUrl) return null;
  return <div className="attachment-preview">
    {file.imageDataUrl && <AnswerImage src={file.imageDataUrl} alt="待发送的图片" />}
    {file.audioDataUrl && <audio src={file.audioDataUrl} controls preload="metadata" aria-label="待发送的语音" />}
    <button className="icon-btn" type="button" disabled={disabled} aria-label="移除附件" title="移除附件" onClick={remove}><X size={16} /></button>
  </div>;
}

export function LockedMessage() {
  return <span className="locked-attachment">图片和语音需在设置中确认已满 18 周岁，受限账号暂不可用。</span>;
}

export function PromptMedia({ message, conceal = false }: { message: PromptContent; conceal?: boolean }) {
  if (message.request_locked) return <LockedMessage />;
  if (message.request_image_url) return <div className="prompt-picture">
    <AnswerImage src={message.request_image_url} alt="提问图片" blur={conceal} />
  </div>;
  if (message.request_audio_url) return <audio className="prompt-voice" aria-label="提问语音"
    controls preload="none" src={message.request_audio_url} />;
  return null;
}

type MediaProps = Pick<PageProps, "act" | "notify"> & {
  device: Pick<DeviceRow, "adult" | "restricted">;
  setFile: (file: Attachment) => void;
};

function useAgeCheck(act: PageProps["act"]) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");

  async function confirmAge() {
    setConfirming(true);
    try {
      await act("set_adult");
      return true;
    } catch {
      setError("未能确认年龄，请重试。");
      return false;
    } finally {
      setConfirming(false);
    }
  }

  return { confirming, error, setError, confirmAge };
}

function AgePrompt({ error, confirming, cancel, confirm }: {
  error: string; confirming: boolean; cancel: () => void; confirm: () => void;
}) {
  return <>
    <p>图片和语音仅限成年人使用。请勿发送私密影像或暴露个人信息。</p>
    {error && <p role="alert">{error}</p>}
    <div className="modal-actions">
      <button type="button" className="ghost-btn" disabled={confirming} onClick={cancel}>取消</button>
      <button type="button" className="pill-btn" disabled={confirming} onClick={confirm}>
        {confirming && <LoaderCircle size={16} className="spin" />}我已满 18 周岁
      </button>
    </div>
  </>;
}

export function MessageTextarea({ device, act, notify, setFile, file, onPasting, ...props }: MediaProps & {
  file?: Attachment;
  onPasting: (active: boolean) => void;
} & ComponentPropsWithRef<"textarea">) {
  const [stage, setStage] = useState<"idle" | "age" | "compressing">("idle");
  const { confirming, error, setError, confirmAge } = useAgeCheck(act);
  const pending = useRef<File | null>(null);
  // A draft may move from a temporary room ID to a permanent one during decode.
  const latest = useRef({ setFile, file, device });
  useLayoutEffect(() => { latest.current = { setFile, file, device }; });
  useLayoutEffect(() => () => {
    if (pending.current) onPasting(false);
    pending.current = null;
  }, [onPasting]);

  function finish() {
    pending.current = null;
    setStage("idle");
    onPasting(false);
  }

  async function prepare(image: File) {
    if (pending.current !== image) return;
    setStage("compressing");
    try {
      const imageDataUrl = await compressImageFile(image, "clipboard");
      const current = latest.current;
      if (pending.current !== image || current.device.restricted || !current.device.adult || current.file) return;
      current.setFile({ imageDataUrl });
    } catch (reason) {
      if (pending.current === image) notify(reason instanceof Error ? reason.message : "无法读取图片，请重试", "error");
    } finally {
      if (pending.current === image) finish();
    }
  }

  function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = clipboardFiles(event.clipboardData);
    if (!files.length) return; // Keep native text insertion, selection and undo.
    event.preventDefault();
    if (pending.current || props.disabled || props.readOnly) return;
    if (device.restricted) return notify("当前账号仅可发送文字", "error");
    if (file) return notify("已有附件，请先移除再粘贴图片", "error");
    if (files.length !== 1) return notify("每次只能粘贴一张图片", "error");
    const image = files[0];
    if (image.type && !image.type.startsWith("image/")) return notify("只能粘贴图片文件", "error");
    pending.current = image;
    onPasting(true);
    setError("");
    if (device.adult) void prepare(image);
    else setStage("age");
  }

  return <>
    <textarea {...props} onPaste={paste} aria-busy={stage === "compressing"}
      placeholder={stage === "compressing" ? "正在本地压缩图片…" : props.placeholder} />
    <Modal open={stage === "age"} title="确认已满 18 周岁" dismissible={!confirming} onClose={finish}>
      <AgePrompt error={error} confirming={confirming} cancel={finish} confirm={async () => {
        if (await confirmAge() && pending.current) void prepare(pending.current);
      }} />
    </Modal>
  </>;
}

type Tool = "photo" | "draw" | "voice";
export function MediaButtons({ device, act, notify, setFile, disabled, worker = false, remaining }: MediaProps & {
  disabled?: boolean; worker?: boolean; remaining?: number;
}) {
  const [tool, setTool] = useState<Tool | null>(null);
  const { confirming, error, setError, confirmAge } = useAgeCheck(act);
  if (device.restricted) return null;

  function choose(next: Tool) {
    setError("");
    setTool(next);
  }
  const gate = !device.adult || confirming;
  return <>
    <button type="button" className="icon-btn media-control" onClick={() => choose("photo")}
      disabled={disabled} title="添加图片或画一张" aria-label="添加图片或画一张"><ImagePlus size={18} /></button>
    <button type="button" className="icon-btn media-control" onClick={() => choose("voice")}
      disabled={disabled} title="录制语音" aria-label="录制语音"><Mic size={18} /></button>
    <Modal open={!!tool && !disabled} className="media-dialog" wide={tool === "draw" && !gate}
      title={gate ? "确认已满 18 周岁" : tool === "voice" ? "录制语音" : "添加图片"}
      onClose={() => setTool(null)} dismissible={!confirming}>
      {gate ? <AgePrompt error={error} confirming={confirming} cancel={() => setTool(null)}
        confirm={confirmAge} /> : tool && <>
        {remaining !== undefined && <p className="tool-time">剩余 {Math.ceil(remaining)} 秒，添加后请在倒计时结束前发送。</p>}
        {tool !== "voice" && <div className="sec-mode-pills attachment-tabs" role="group" aria-label="图片来源">
          <button type="button" aria-pressed={tool === "photo"} onClick={() => choose("photo")}><ImageIcon size={15} />选图片</button>
          <button type="button" aria-pressed={tool === "draw"} onClick={() => choose("draw")}><Brush size={15} />画一张</button>
        </div>}
        {error && <p className="attachment-error" role="alert">{error}</p>}
        <AnswerTools mode={tool} project={!worker} notify={(message, type) => {
          if (type === "error") setError(message);
          else notify(message, type);
        }} onSubmit={async file => { setFile(file); setTool(null); }} />
      </>}
    </Modal>
  </>;
}

const icons = { any: MessageCircle, normal: MessageCircle, photo: ImageIcon, voice: Mic, draw: Brush };
export function PreferencePicker({ value, change, disabled }: {
  value: ReplyPreference; change: (mode: ReplyPreference) => void; disabled?: boolean;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const Icon = icons[value];
  return <>
    <button className="preference-trigger" ref={button} type="button" aria-label={"回复偏好，" + preferenceNames[value]}
      aria-expanded={open} disabled={disabled} onClick={() => setOpen(v => !v)} title="希望对方怎么回复？">
      <Icon size={16} /><span>{value === "any" ? "回复偏好" : "想要" + preferenceNames[value]}</span><ChevronDown size={12} />
    </button>
    {open && <AnchoredPanel anchor={button} label="回复偏好" close={close} className="preference-panel">
      <div className="chat-panel-head">希望对方怎么回复？</div>
      {(["any", "normal", "photo", "voice"] as const).map(mode => {
        const OptionIcon = icons[mode];
        return <button type="button" key={mode} aria-pressed={value === mode} onClick={() => {
          change(mode); close(); button.current?.focus({ preventScroll: true });
        }}><OptionIcon size={16} />{preferenceNames[mode]}{value === mode && <Check size={15} />}</button>;
      })}
      <div className="chat-panel-head">只提示这一次，不额外扣算力。</div>
    </AnchoredPanel>}
  </>;
}
