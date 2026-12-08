# InstagramDM

[한국어](README.md)

InstagramDM is a native macOS client for Instagram direct messages. It brings Instagram’s web inbox into a SwiftUI app and uses a local Chromium profile to connect to Instagram. It runs on macOS 14 or later on Apple Silicon and Intel Macs.

## Install and sign in

1. Open the DMG and drag `InstagramDM.app` into **Applications**. [Download 0.2.0 for macOS](https://github.com/yeonfish6040/DM/releases/download/v0.2.0/InstagramDM-0.2.0-macOS.dmg)
2. On first launch, keep **System Language** or choose **English** or **한국어**. To change it later, open the InstagramDM menu and choose **Language…**.
3. If the app cannot find Chrome, choose **Choose Chromium…** from the InstagramDM menu and select Chrome, Chrome for Testing, or Chromium.
4. Choose **Log In to Instagram** and complete sign-in and any requested verification on the Instagram page in the app. Once the inbox loads, InstagramDM hands the session to Chromium.

## Using the inbox

- Search conversations and scroll to load more. Scroll up in a conversation to load earlier messages and keep your reading position.
- Send text, photos, videos, and stickers. Use the controls next to a message to reply or add a reaction.
- Click a photo or video to preview it in the app. Reels open in your default browser.
- A gray check marks the latest sent message awaiting read confirmation. A green check marks the last message confirmed as read.
- Allow macOS notifications to see a preview of a new unread message when Instagram provides one. While the app is in the background, it checks the inbox from a separate Chromium tab without opening the conversation for the notification.

## Build from source

Open `InstagramDM.xcodeproj` in Xcode and build the `InstagramDM` scheme. The app connects to the installed Chromium browser over a local pipe and stores its browser profile in `~/Library/Application Support/InstagramDM/Chromium`.

## Login and session handling

The login window uses a temporary WebKit data store. Once Instagram opens the inbox, the app passes valid Instagram cookies for `instagram.com` and `www.instagram.com` to its Chromium profile. Your credentials and verification codes go through Instagram’s own login form. The additional verification options depend on your account. In-app passkey support is unverified.

To troubleshoot sign-in, inspect the macOS unified log for login events and the cookie handoff. The log records route paths and handoff results.

```sh
log show --last 1h --predicate 'subsystem == "dev.yeonfish.InstagramDM" AND category == "LoginFlow"'
```
