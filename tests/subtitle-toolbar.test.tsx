import { test, expect } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Subtitles } from "@/components/subtitles";
import { useSession } from "@/lib/state";

test("folding the subtitle toolbar keeps the search, closing search restores all cues", () => {
  const detail = {
    lines: [
      { t: 0, text: "first", zh: "第一句" },
      { t: 3, text: "next", zh: "第二句" },
    ],
    chat: [],
    guide: "",
    essay: "",
  };
  function Transcript() {
    useSession();
    return <Subtitles d={detail} e={{ URL: "test", Title: "Test" }} />;
  }
  const click = (name: string) =>
    fireEvent.click(screen.getByRole("button", { name }));
  try {
    render(<Transcript />);
    click("搜索原文或译文");
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "第二" },
    });
    expect(screen.queryByRole("button", { name: /first/ })).toBeNull();
    click("收起字幕工具栏");
    expect(screen.queryByRole("searchbox")).toBeNull();
    click("展开字幕工具栏");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe(
      "第二",
    );
    click("关闭搜索");
    expect(screen.getByRole("button", { name: /first/ })).toBeTruthy();
  } finally {
    cleanup();
  }
});
