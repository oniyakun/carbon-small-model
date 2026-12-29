import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { SPRING } from "@/lib/motion";
import { ChevronRight, Copy, Download, Eye, EyeOff, X } from "lucide-react";
import { PRICES, PRODUCT_NAME } from "@/lib/config";
import { ago } from "@/lib/utils";
import { prepareJobSound, releaseJobSound } from "@/lib/job-alert";
import { ConfirmDialog, PageIntro, usePageAction, type PageProps } from "./SecondaryUi";
import { AccountSettings, type AccountMode } from "./AccountDialog";

function readStoredPreference<T extends string>(key: string, allowed: readonly T[]) {
  if (typeof window === "undefined") return null;
  const value = window.localStorage.getItem(key) as T | null;
  return value && allowed.includes(value) ? value : null;
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
  disabled,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="sec-setting-row">
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        className={`sec-switch ${checked ? "on" : ""}`}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <motion.i initial={false} animate={{ x: checked ? 16 : 0 }} transition={SPRING.snappy} />
      </button>
    </div>
  );
}


type SettingsDialog = "adult" | "rename" | "renew" | "login" | "logout" | "erase";

export function SettingsView({ state, act, notify, onOpen, onRefresh }: PageProps & {
  onOpen: (mode: AccountMode) => void; onRefresh: () => Promise<void>;
}) {
  const { device } = state;
  const { busy, run } = usePageAction({ act, notify });
  const [dialog, setDialog] = useState<SettingsDialog | null>(null);
  const [name, setName] = useState(device.display_name);
  const [muteWord, setMuteWord] = useState("");
  const [feedback, setFeedback] = useState("");
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [loginCode, setLoginCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [sound, setSound] = useState(
    () => readStoredPreference("carbon-sound", ["on", "off"] as const) !== "off",
  );
  const [vibration, setVibration] = useState(
    () => readStoredPreference("carbon-vibration", ["on", "off"] as const) !== "off",
  );
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => setInstallPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function installApp() {
    if (!installPrompt) {
      notify(/iphone|ipad|ipod/i.test(navigator.userAgent)
        ? "请点 Safari 分享按钮，再选择“添加到主屏幕”"
        : "请在浏览器菜单中选择“安装应用”或“添加到主屏幕”");
      return;
    }
    try {
      await installPrompt.prompt();
      if ((await installPrompt.userChoice).outcome === "accepted") notify(`已开始安装${PRODUCT_NAME}`);
    } catch {
      notify("请从浏览器菜单中添加到主屏幕", "error");
    } finally {
      setInstallPrompt(null);
    }
  }

  async function copyCode() {
    if (!device.login_code) return;
    try {
      await navigator.clipboard.writeText(device.login_code);
      notify("转移码已复制");
    } catch {
      setShowCode(true);
      notify("复制失败，请手动选择转移码", "error");
    }
  }

  const nickname = name.trim();
  const canRename = nickname.length >= 2 && nickname !== device.display_name;
  const validCode = loginCode.trim().length === 8 && loginCode.trim() !== device.login_code;
  const canAdd = muteWord.trim() && state.mutes.length < 30 && !state.mutes.includes(muteWord.trim());

  async function updateName() {
    if (!canRename) return;
    const previous = device.display_name;
    setDialog(null);
    setName(nickname);
    const saved = await run("set_name", { name: nickname }, "昵称已保存");
    if (!saved) setName(previous);
  }

  async function generateCode(renew: boolean) {
    if (await run("generate_login_code", { renew }, "转移码已生成")) {
      setShowCode(true);
      setDialog(null);
    }
  }

  const dialogs = {
    adult: {
      title: "确认已满 18 周岁",
      text: "图片和语音消息仅对成年人开放。确认后无法在设置中撤销。",
      label: "我已满 18 周岁",
      submit: async () => {
        setDialog(null);
        await run("set_adult");
      },
    },
    rename: {
      title: "确认修改昵称？",
      text: `昵称将改为「${nickname}」，本次修改需消耗 ${PRICES.rename} 算力。当前余额 ${device.credits} 算力。`,
      label: "确认修改",
      submit: updateName,
    },
    renew: {
      title: "重新生成转移码？",
      text: "原有转移码将立即失效。请妥善保存新码。",
      label: "重新生成",
      submit: () => generateCode(true),
    },
    login: {
      title: "切换身份？",
      text: "切换前请先保存当前转移码，之后可用它重新登录。",
      label: "切换身份",
      submit: async () => {
        if (await run("login_code", { code: loginCode.trim() }, "已切换身份")) window.location.reload();
      },
    },
    logout: {
      title: "退出当前身份？",
      text: "退出后会创建新的匿名身份。请先保存当前转移码，以便找回原有记录。",
      label: "确认退出",
      submit: async () => {
        if (await run("logout_code")) window.location.reload();
      },
    },
    erase: {
      title: "永久清空个人数据？",
      text: "将清除当前身份的提问、喜欢的小模型、委托、通知、评分和屏蔽设置，清零算力并重置昵称和称号。" +
        (device.account ? "此操作会影响所有已登录设备，不会注销邮箱账号。" : "") + "此操作无法撤销。",
      label: "永久清空",
      submit: async () => {
        if (await run("erase_all", {}, "已清空个人数据")) {
          // Discard any drafts and media previews held by other views as well.
          window.location.reload();
        }
      },
    },
  };
  const confirmation = dialog && dialogs[dialog];

  return (
    <section className="view-page sec-page sec-settings">
      <PageIntro title="设置" />
      <AccountSettings state={state} notify={notify} onOpen={onOpen} onRefresh={onRefresh} />
      <section className="sec-panel">
        <h2>碳基小模型档案</h2>
        <div className="sec-setting-row sec-form-row">
          <div>
            <label htmlFor="settings-name">昵称</label>
            <p>显示在回答和榜单中。{device.display_name ? `改名需 ${PRICES.rename} 算力。` : "首次设置免费。"}</p>
          </div>
          <form className="sec-inline-form" onSubmit={(event) => {
            event.preventDefault();
            if (!canRename || busy) return;
            if (device.display_name) setDialog("rename");
            else void updateName();
          }}>
            <input id="settings-name" className="input" value={name} maxLength={12} minLength={2}
              disabled={busy === "set_name"} required autoComplete="nickname"
              onChange={(event) => setName(event.target.value)} placeholder="输入 2–12 个字符" />
            <button type="submit" className="pill-btn small" disabled={!!busy || !canRename}>保存</button>
          </form>
        </div>
        <div className="sec-setting-row">
          <div>
            <strong>年龄确认</strong>
            <p>使用图片和语音消息需要年满 18 周岁。</p>
          </div>
          {device.adult ? <span className="sec-field-hint">已确认</span> :
            <button type="button" className="ghost-btn small" disabled={!!busy}
              onClick={() => setDialog("adult")}>确认年龄</button>}
        </div>
        <ToggleRow title="接受指定委托" description="允许别人把你添加为喜欢的小模型，单独找你回答。关闭后仍能回复已有委托。"
          checked={device.accept_dm}
          onChange={(value) => void act("set_accept_dm", { value }).catch(() => undefined)} />
        <ToggleRow title="接收其他语言的问题" description="上班时也愿意尝试用其他语言回答。"
          checked={device.link_global}
          onChange={(value) => void act("set_link_global", { value }).catch(() => undefined)} />
      </section>

      <section className="sec-panel">
        <h2>设备偏好</h2>
        <ToggleRow title="接单提示音" description="来题时响一声。关掉声音，后台标签页仍会闪动提醒。"
          checked={sound} onChange={(next) => {
            setSound(next);
            window.localStorage.setItem("carbon-sound", next ? "on" : "off");
            if (next) prepareJobSound();
            else releaseJobSound();
          }} />
        <ToggleRow title="接单振动" description="仅在支持振动的设备上生效。"
          checked={vibration} onChange={(next) => {
            setVibration(next);
            window.localStorage.setItem("carbon-vibration", next ? "on" : "off");
          }} />
        <div className="sec-setting-row">
          <strong>{PRODUCT_NAME}</strong>
          <button type="button" className="ghost-btn small" onClick={() => void installApp()}>
            <Download size={16} /> 添加到主屏幕
          </button>
        </div>
      </section>

      {!device.account && <section className="sec-panel">
        <h2>访客转移码</h2>
        <div className="sec-setting-row sec-form-row">
          <div>
            <strong>当前转移码</strong>
            <p>换设备时可用此码登录，请勿分享给他人。</p>
          </div>
          <div className="sec-code-display">
            {device.login_code && <>
              <code>{showCode ? device.login_code : "••••••••"}</code>
              <button type="button" className="icon-btn" onClick={() => setShowCode(!showCode)}
                aria-label={showCode ? "隐藏转移码" : "显示转移码"}>
                {showCode ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
              <button type="button" className="icon-btn" onClick={() => void copyCode()} aria-label="复制转移码">
                <Copy size={17} />
              </button>
            </>}
            <button type="button" className="ghost-btn small" disabled={!!busy}
              onClick={() => device.login_code ? setDialog("renew") : void generateCode(false)}>
              {device.login_code ? "重新生成" : "生成转移码"}
            </button>
          </div>
        </div>
        <div className="sec-setting-row sec-form-row">
          <label htmlFor="login-code">使用已有转移码</label>
          <form className="sec-inline-form" onSubmit={(event) => {
            event.preventDefault();
            if (validCode && !busy) setDialog("login");
          }}>
            <input type="password" id="login-code" className="input" value={loginCode}
              maxLength={8} autoComplete="off" placeholder="输入 8 位转移码"
              onChange={(event) => setLoginCode(event.target.value.trim().toUpperCase())} />
            <button type="submit" className="ghost-btn small" disabled={!!busy || !validCode}>切换</button>
          </form>
        </div>
        {device.login_code && <div className="sec-setting-row">
          <strong>当前身份</strong>
          <button type="button" className="ghost-btn small" disabled={!!busy}
            onClick={() => setDialog("logout")}>退出此身份</button>
        </div>}
      </section>}

      <section className="sec-panel">
        <h2>屏蔽设置</h2>
        <div className="sec-setting-row sec-form-row">
          <div>
            <label htmlFor="mute-word">静音词</label>
            <p>答题时隐藏这些词，已添加 {state.mutes.length}/30。</p>
          </div>
          <form className="sec-inline-form" onSubmit={(event) => {
            event.preventDefault();
            if (canAdd) {
              setMuteWord("");
              void act("add_mute", { word: muteWord.trim() }).catch(() => {
                setMuteWord((current) => current || muteWord);
              });
            }
          }}>
            <input className="input" id="mute-word" value={muteWord} maxLength={20}
              onChange={(event) => setMuteWord(event.target.value)}
              placeholder="输入不想回答的词" />
            <button type="submit" className="ghost-btn small" disabled={!canAdd}>添加</button>
          </form>
        </div>
        {state.mutes.length > 0 && <div className="sec-tags">
          {state.mutes.map((word) => <button key={word} type="button"
            onClick={() => void act("delete_mute", { word }).catch(() => undefined)} aria-label={`移除静音词 ${word}`}>
            <span>{word}</span> <X size={14} />
          </button>)}
        </div>}
        <div className="sec-setting-row">
          <strong>已屏蔽的用户</strong>
          {!state.blocks.length && <span className="sec-field-hint">暂无</span>}
        </div>
        {state.blocks.map((block) => (
          <div key={block.id} className="sec-setting-row">
            <div>
              <strong>{block.name}</strong>
              <p>{block.scope === "answer" ? "回答者" : block.scope === "dm" ? "委托对象" : "提问者"} · {ago(block.created_at)}</p>
            </div>
            <button type="button" className="ghost-btn small" disabled={!!busy}
              onClick={() => void run("unblock", { blockId: block.id }, "已恢复响应")}>恢复</button>
          </div>
        ))}
      </section>

      <section className="sec-panel">
        <h2>协议与数据</h2>
        <div className="sec-setting-row">
          <strong>投诉与反馈</strong>
          <button type="button" className="ghost-btn small" disabled={!!busy}
            onClick={() => setFeedbackOpen(true)}>写反馈</button>
        </div>
        <a className="sec-setting-row" href="/terms" target="_blank" rel="noreferrer">
          用户协议与隐私政策 <ChevronRight size={17} />
        </a>
        <div className="sec-setting-row">
          <strong>个人数据</strong>
          <button type="button" className="ghost-btn small danger-text" disabled={!!busy}
            onClick={() => setDialog("erase")}>清空个人数据</button>
        </div>
      </section>

      {feedbackOpen && <ConfirmDialog title="投诉与反馈" label="提交反馈" busy={!!busy}
        disabled={feedback.trim().length < 5} onClose={() => setFeedbackOpen(false)}
        onConfirm={async () => {
          if (await run("complaint", { text: feedback.trim() }, "已提交，处理结果会通过站内通知送达")) {
            setFeedbackOpen(false);
            setFeedback("");
          }
        }}>
        <div className="field">
          <label htmlFor="feedback-content">发生了什么？</label>
          <textarea id="feedback-content" className="textarea" rows={5} maxLength={500} value={feedback}
            disabled={!!busy} placeholder="请写下遇到的问题和大致时间，别填密码或转移码。"
            onChange={(event) => setFeedback(event.target.value)} />
          <span className="sec-field-hint">至少 5 字，处理结果会发到通知里。已输入 {feedback.length}/500</span>
        </div>
      </ConfirmDialog>}
      {confirmation && <ConfirmDialog
        title={confirmation.title} label={confirmation.label} busy={!!busy}
        danger={dialog === "erase"} disabled={dialog === "rename" && device.credits < PRICES.rename}
        onClose={() => setDialog(null)} onConfirm={() => void confirmation.submit()}>
        <p>{confirmation.text}</p>
      </ConfirmDialog>}
    </section>
  );
}
