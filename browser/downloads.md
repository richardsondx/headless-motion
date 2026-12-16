# Download a scene

Choose **Video format** above the preview, then **Download**. Encoding happens on the device. You can keep playing or cancel the export. All three formats are silent.

| Format | Video codec | Browser MIME type |
| --- | --- | --- |
| MP4 (default in the app) | H.264 | video/mp4 |
| MOV (QuickTime) | H.264 | video/quicktime |
| WebM | VP9 | video/webm |

Use Chrome on HTTPS or localhost. Encoder support depends on the browser and device. If H.264 is unavailable, select WebM. The app never changes formats silently.

The JavaScript API retains WebM as its default for existing integrations. Call `await renderVideo(scene, {format:"mp4"})` or use `"mov"` or `"webm"`. The result is a Blob. The MCP tool still exports WebM.
