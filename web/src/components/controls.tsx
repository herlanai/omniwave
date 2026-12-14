import { useState, type ComponentProps } from "react";
import { Button } from "./ui/button";
import { Icon, type IconName } from "./icons";
import { report } from "@/lib/state";
import { tr } from "@/lib/locale";
const tips: Record<string, string> = {
  loop: "单句循环",
  note: "摘录与笔记",
  finish: "切换已听完状态",
  enqueue: "下一集播放",
  copyLine: "复制字幕",
  poster: "生成海报",
  tech: "已订阅",
  addTech: "订阅节目",
  like: "收藏",
  play: "播放",
  dequeue: "移出队列",
};
type Props = Omit<ComponentProps<typeof Button>, "onClick"> & {
  action: string;
  icon?: IconName;
  label?: string;
  n?: number | string;
  run?: () => unknown;
};
export function Action({
  action,
  run,
  icon,
  label = "",
  n = "",
  title,
  children,
  disabled,
  type = "button",
  ...props
}: Props) {
  const [pending, setPending] = useState(false);
  async function activate() {
    try {
      const result = run?.();
      if (result instanceof Promise) {
        setPending(true);
        await result;
      }
    } catch (e) {
      report(e);
    } finally {
      setPending(false);
    }
  }
  return (
    <Button
      type={type}
      data-a={action}
      data-n={n}
      title={tr(title ?? (label || tips[action] || icon || ""))}
      onClick={activate}
      disabled={pending || disabled}
      {...props}
    >
      {icon && <Icon name={icon} />}
      {tr(label)}
      {children}
    </Button>
  );
}
export function Thumb({ url }: { url?: string }) {
  return url && /^https?:\/\//i.test(url) ? (
    <img
      className="thumb"
      src={url}
      loading="lazy"
      referrerPolicy="no-referrer"
      alt=""
    />
  ) : (
    <Icon name="Headphones" />
  );
}
