# KEEL to ChatGPT

This optional Chrome or Edge extension puts an annotated PNG into a selected ChatGPT **browser** conversation for review. The standalone simulator also works with no extension. For the desktop app or a different chat window, choose **Copy for ChatGPT** and paste there, or attach the saved PNG.

1. Extract the folder. In Chrome open `chrome://extensions` or in Edge open `edge://extensions`. Enable Developer mode, choose **Load unpacked** and select the folder containing `manifest.json`. Pin **KEEL to ChatGPT** in the toolbar.
2. If you open Keel.html directly from disk, allow access to file URLs in the extension's Details.
3. Open the desired conversation at https://chatgpt.com and click the extension icon in that tab. The **Chat** badge identifies the paired tab.
4. Open Keel.html in the same browser profile. Click the extension icon once in that tab. The **F1** badge confirms the connection.
5. Press **F1**, draw or number the issues and add notes. Choose **Paste to ChatGPT**. This passes the image and notes to the paired composer and may start its attachment upload. Check the draft and send it yourself.

Repeat the pairing after a reload or a change of conversation. If the browser or ChatGPT rejects a scripted paste, use **Copy for ChatGPT** followed by Ctrl+V or ⌘V. Check for an existing attachment first.

The extension uses temporary access to tabs you explicitly activate, the scripting API and session storage for the two tab IDs. It does not read other conversations, use the system clipboard, store frames, automate Send or require an API key.
