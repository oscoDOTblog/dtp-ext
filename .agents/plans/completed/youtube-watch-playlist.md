# YouTube watch playlist override

Add an opt-in dtp-ext panel on desktop YouTube watch pages with an active playlist. The popup's uploads-link generator is a separate tool.

## Behavior

- Keep the YouTube player and match the watch panel's playback controls, track selection, current position, collapse, and access to YouTube's playlist and video actions.
- Add **Reverse order** alongside Loop and Shuffle. Reverse the visible order and playback traversal without restarting the current video or editing the saved playlist. In `A → B → C → D`, reversing on B shows `D → C → B → A`. Next and autoplay target A. Previous targets C.
- Reverse and Shuffle are mutually exclusive. Loop wraps in the active direction once the complete queue is available. Remember the reverse preference by playlist for the current tab.

## Implementation

- Use the existing MV3 content-script registration helper. Register on desktop YouTube so the panel also mounts when a watch page opens through in-page navigation. The switch is available from the popup's YouTube Playlist tool and new-tab Settings. Refresh open YouTube tabs after changing it.
- The settings page registers the script directly. The service worker reconciles the saved preference if the popup closes before registration finishes. A failed registration restores the previous preference and shows the browser's error.
- Keep the watch-page playback adapter isolated from panel rendering. Use the current playlist entry's position to distinguish duplicate video IDs. Retain native navigation endpoints and actions. Schedule playlist updates independently of animation frames so playback can advance in background tabs.
- Leave YouTube's panel available when its playlist data or playback hooks are unavailable. **YouTube controls** opens the native panel for playlist actions. A row's action button opens its native menu.
- Use icon buttons with accessible names and hover hints.
- Reverse the loaded window of long playlists. Use original navigation endpoints for adjoining items, track progress against the playlist's full length, and only wrap when the destination at the opposite end is known.

## Verification

- Start a playlist from the middle and compare the active video and timestamp before and after pressing **Reverse order**. Check the player's Next and Previous buttons, then seek to the end and confirm autoplay continues in reverse.
- At the end of the reversed list, check that Loop wraps to the opposite end when the destination is known. Check that Shuffle clears Reverse.
- Select a row, go Back, and switch to a second playlist. Check that the first playlist remembers its choice and that a long uploads playlist keeps reversing as the loaded window changes. Use duplicate video IDs at different positions to verify the active row.
- Check collapse, native playlist controls, and row actions. Verify account-specific actions separately with an appropriate signed-in test account.
