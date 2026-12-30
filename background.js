// =========================================
// EasyRead Chrome Extension (Manifest V3)
// サイドパネル制御 & 右クリックメニュー連携
// =========================================

// 拡張機能のインストール・更新時の初期設定
chrome.runtime.onInstalled.addListener(() => {
  // 拡張機能アイコンをクリックしただけでサイドパネルが開くようにする
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch((error) => console.error("setPanelBehavior error:", error));
  }

  // 右クリックメニューを作成（テキスト選択時に表示）
  chrome.contextMenus.create({
    id: "easyread-send-selection",
    title: "EasyReadで中学生英語にする",
    contexts: ["selection"]
  });
});

// 右クリックメニューがクリックされたときの処理
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "easyread-send-selection") return;
  if (!info.selectionText) return;

  try {
    // 選択されたテキストを一時的に拡張機能ストレージに保存
    // （サイドパネル側のJSで chrome.storage.local.get("pendingText") すれば受け取れます）
    await chrome.storage.local.set({
      pendingText: info.selectionText.trim(),
      pendingTimestamp: Date.now()
    });

    // 現在のタブでサイドパネルを開く
    if (tab && tab.windowId && chrome.sidePanel && chrome.sidePanel.open) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    }
  } catch (error) {
    console.error("Failed to send selection to side panel:", error);
  }
});