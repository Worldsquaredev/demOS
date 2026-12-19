# What's new in demOS

Every demOS update, newest first. Each entry says what changed, what doesn't work yet, and anything you need to do.

> Kept as history: the wording of every entry as published through 0.1.6, before the December 2026
> website update rewrote the entries for the new release format. Do not edit.

## 0.1.6 (16 December 2026)

**Decisions in your groups**

- New groups use a rulebook you can see and change together. Existing groups keep their current ("Classic") rules until they choose to adopt the new ones.
- By default, a new group decides by consent. Everyone answers Consent or Object, anonymously, with an optional reason. A decision closes early once everyone has answered, and otherwise after its response window.
- An objection leads to an anonymous vote. More than half of the valid votes decides.
- Members can suggest changes to a proposal. The author accepts or declines each suggestion; a declined suggestion can become an alternative. A proposal with several options goes straight to a ranked vote that includes "Neither".
- Every decision gets a written outcome and a place in the group's decision register. Members can challenge a decision within 7 days, and decisions can name who follows through and when to review them.
- Groups can create roles, filled by drawing lots (anyone drawn can say no) or by elections the rules run themselves, with no one approving candidates. Elections for several seats use the single transferable vote. Role holders can be removed by an anonymous vote. A group can give a role up to six specific powers, and never the power to decide for others.
- Five guardrails can never be voted away: equal voice, an open record, rules that stay changeable, minimum notice, and anonymity.
- Results are final when voting closes. A ballot that hasn't arrived by then is not counted, and your vote page says so plainly.

**Names and privacy**

- Setup now asks for a nickname and tells you that everyone in your communities sees it. If you skip it, demOS uses "User" and the last five characters of your account ID.
- Nicknames don't have to be unique. When two people share one, both are shown with a short ID tag so you can tell them apart.
- You can choose to share your real name in a private group. It is encrypted for that group and never shown anywhere else.
- If you set your name before 0.1.6, demOS reminds you once that it is visible and offers to change it.

**Staying connected**

- Your devices can now find each other beyond your home Wi-Fi.
- A locked device keeps syncing, relaying and doing its share of voting work, so decisions can close while everyone's demOS is locked. It uses a separate duty key that cannot vote for you, post, read private groups or change your account.
- Your phone can check whether your locked PC is nearby.
- If a ballot is taking a long time to deliver, your vote page shows since when.

**Other changes**

- "Link to my account" is now on the welcome screen.
- Phones catch up much faster after time away, and computers use far less processing power.
- This page: after each update, both apps show a "See what's new" link to it for 7 days.

**Test data removed**

- During testing, some accounts, answers and one draft proposal made by our test setup reached real devices. 0.1.6 removes them from every device and refuses them if they arrive again. Nothing written by a real person is removed.
- Because global poll answers are anonymous, we could not separate test answers from real ones, so all global poll results start again. Please answer again.

**Before you update**

- Everyone in a group needs 0.1.6 for the new decision features. demOS tells you when a feature needs it.
- Save an account backup from Settings first.

## 0.1.5 (7 December 2026)

- Charter 1.2: the same words with the em dashes removed. You're asked to acknowledge it again, one section per page.
- Updates: both apps check every day at 9:00 (or as soon as demOS next runs), download new versions in the background and tell you when one is ready. Installing still asks you first. On Android, allow notifications for demOS to see the alert.
- Android Home: tap a row to expand it, swipe right to skip it, and use Dismiss after answering.
- Ranked global polls: drag options to reorder them.
- The "Global community … binds nothing" notices are gone.
- Android "Report a problem" has one "Open email draft" button that puts the report in the email for you.
- Offline sharing: each app carries both current packages, signed with the release key, to hand to nearby devices with no internet.
- The Windows download is larger (about 155 MB) because it now carries the Android app for offline sharing.

## 0.1.4 (6 December 2026)

- Android uses the blue demOS pillar as its launcher icon.
- "Report a problem" opens an email draft to the beta team. You choose what to attach and send it yourself.
- Windows updates started from this version no longer ask whether to uninstall first. When updating from 0.1.3, choose "Do not uninstall" if asked.

## 0.1.3 (6 December 2026)

- Settings has a single "Check for updates" button. It asks GitHub first, then nearby demOS devices on your Wi-Fi.
- From 0.1.0 or 0.1.1, install this version by hand once.

## 0.1.2 (5 December 2026)

- Both apps check GitHub for signed updates. A download is kept only if its size and fingerprint match the signed version file.
- The Windows app no longer contains the website: it opens straight into demOS.

## 0.1.1 (5 December 2026)

- Both apps open on Home after setup.
- The built-in polls for everyone live under the name "Global".

## 0.1.0 (5 December 2026)

- The first beta for Windows and Android: communities, proposals, polls and elections, anonymous voting, the 20 built-in global polls, syncing between your devices and nearby devices, and account backups.
- The original notes for 0.1.0 to 0.1.2 are no longer on GitHub; these entries are written from the project history.
