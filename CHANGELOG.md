# What's new in demOS

Follow the development of demOS, explore new capabilities and learn about improvements that may affect you and your communities.

## 0.1.9 (26 December 2026)

> Headline: External group links, offline helper nodes, and faster large votes
> Summary: Groups can now share links to where they chat outside demOS once members agree, anyone can run a dedicated Linux or Raspberry Pi helper node (and share its setup package offline straight from the app), and large anonymous votes run faster and more reliably.
> Highlight: **Where we talk.** Groups can list links to Slack, Teams, Discord, or other external spaces once approved by group consent.
> Highlight: **Offline-shareable helper nodes.** Run a 24/7 helper on Linux or a Raspberry Pi, or copy and share its setup package directly from the app with no internet.
> Highlight: **Faster, stronger network.** Large anonymous polls run faster, fresh devices sync cleanly, and a full security pass tightened validation and storage.
> Notice: Before you update | Save an account backup through Settings.
> Notice: Global community | The Global community never lists external communications links.
> Record: https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.9-beta.12

**Where we talk**

- Non-global communities can now display links to external chat spaces (such as Slack, Microsoft Teams, or Discord) in a "Where we talk" row inside the top community card.
- Adding, editing, or removing links goes through a group consent decision by default. Pending links stay hidden until the group agrees, and only valid HTTPS links are shown.
- The Global community never has external communications links.

**Dedicated helper nodes (Linux and Raspberry Pi)**

- Anyone with a Linux computer or Raspberry Pi can now run an optional, account-free helper node to stay online 24/7 and help carry signed network traffic.
- Every desktop and Android app now bundles the self-contained helper package alongside the Windows and Android installers, so you can copy, share, and start a helper node with no internet connection.
- The website's Download, Technology, and Changelog pages now include setup steps for running a helper node, and Help & tips and Settings (under Support the network) point you to both the offline share option and the download page.

**Faster and more reliable**

- Large anonymous polls (up to hundreds of voters) now validate ballots and draw review panels much faster while using less memory.
- Fresh devices syncing into active communities now receive decision-handoff records cleanly without rejecting them.

**Safer**

- A security and red-team pass closed gaps in input validation, resource limits, peer-authentication replay checks, link validation, and storage write recovery.
- Outside libraries on phone and computer were updated to remove known security advisories, and build instructions now use reproducible installs.

**Limits to know**

- Running a helper node on a Raspberry Pi or Linux machine with systemd is new: tell us through Settings, Help, Report a problem if anything in the setup guide reads wrong.
- A private group join request still goes to the device that made the invite link, so that device must be online with Support the network on.

## 0.1.8 (22 December 2026)

> Headline: Easier to find your way, and to bring people in
> Summary: Invite links now open demOS from a message or a phone camera, and approved people join on their own. Help & tips answers common questions in plain words, short tours show you around, Home puts what needs you first, and a private History finds everything you took part in.
> Highlight: **Invites that just work.** Tap the link or scan the code with your phone camera; once approved, people join automatically.
> Highlight: **Help and tours.** Plain-language answers and short guided tours, so nobody needs to be shown around.
> Highlight: **What matters first.** Home lists meetings happening now and votes closing soon before everything else, the same on phone and computer.
> Notice: Before you update | Save an account backup through Settings.
> Notice: Invite links go through demos.us.com | New invite links start with demos.us.com/join. The invitation itself sits after the # and never reaches the website. Links made by 0.1.7 keep working.
> Notice: Archiving a group is final | A group with members can now be archived by a two-thirds vote. It becomes read-only for good; there is no way to reopen it yet.
> Record: https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.8-beta.11

**Invites that open demOS**

- Invite links are now web links (demos.us.com/join). Tap one in a message or email, or point your phone's camera at the invite QR code, and demOS opens the invitation. On Windows, the link opens a page with an "Open the invite in demOS" button.
- If demOS isn't installed yet, the page that opens explains how to install it and then join. The page reads the invitation in your browser and sends nothing anywhere.
- Inviting someone now comes with numbered steps, and the message you share explains itself to people who have never used demOS.
- When a member approves your request to join a private group, you join automatically once the group reaches your device, and demOS tells you. Public links join you as soon as the group arrives.

**Help and tours**

- Help & tips is rewritten in plain words for everyone, including people who aren't confident with technology: getting started, groups and invitations, deciding together, voting privacy, devices and backup, connection, updates, safety, and the words demOS uses. Both apps share the same answers.
- Short guided tours show you around the first time you open Home, look for a group, open a group, write a proposal, start a poll or election, or invite people. Skip a tour at any time; Help & tips can show them again. The old tips are now part of the tours.
- Proposals can start from eight templates written for community groups: a general idea, spending money, an event, a project, a guideline, a statement, working with another group, and a request to someone outside. Each section suggests what to write; the suggestion is never saved as your words.

**What matters first**

- Home now orders everything the same way on phone and computer: meetings happening now in your groups first, then whatever closes soonest (votes, meetings about to start, decisions due for review), then news, newest first. Global and other public content comes after your own groups.
- On a computer, Home has **My stuff** (what you made or took part in) above **Activity** (everything else from your groups), with nothing in both. The Activity page shows everything together. On a phone, your own things come first in one Activity list.
- Meetings from your groups now appear in the list, with "Happening now" while they run.

**Your history**

- demOS now counts what you took part in: proposals, polls, elections and moderation. On a computer the counts are in the menu; on a phone they sit beside the demOS name on Home. Each opens a History page where you can search, sort and open anything still open, for example to change a vote.
- Only you can see your history. It is worked out on your own device from what is already there, including your anonymous votes, and it is never sent anywhere.

**Groups**

- The person who started a group can delete it while nobody else has joined. It disappears for good, on every device.
- A group with members can be archived by proposing "Archive the group (read-only)" in its rules. It needs at least two-thirds of the votes, even if the group set a lower threshold. An archived group stays readable, nothing new can be added, and members can still leave.
- The computer app now has a **Leave group** button in the group's Settings tab.
- The group page's report link is a small "Report" on both apps.

**Settings and layout**

- Settings follow one order in both apps: Account, Devices, Backup, Notifications, Appearance, Privacy, Network, Help and About demOS. Every section starts closed; open the one you need. Support the network and Updates & sharing are inside Network.
- The phone has a new Privacy section explaining, in plain words, who can see what.
- On a computer, the menu can be collapsed to icons, and its items spread evenly down the window.
- The phone uses the same icons as the computer for proposals, polls, elections and moderation.

**Windows**

- The installer now installs Microsoft Edge WebView2 when a PC doesn't have it, also when updating. Before, those PCs showed a grey window. Installing it needs an internet connection.
- Installed copies ignore an old development signing key left over from earlier installs, so updates from nearby devices are checked against the release key only.

**Cleaner and safer**

- Unfinished features that were never shown are gone: a badge and points system, an unused AI writing assistant, wallet sign-in, and parts that displayed made-up example data. demOS has no AI features.
- "Rendezvous nodes" is gone from Settings. No such servers existed, so the setting did nothing; devices find each other through Tor starting points and on the same Wi-Fi.
- Outside libraries with known security problems were updated, and old unused code that carried most of them was removed.
- A test group created on one of the team's own devices is removed from every device when it updates.

**Limits to know**

- A join request still goes to the device that made the invite link, so that device must be online with Support the network on.
- Archiving a group can't be undone yet.
- Help, tours and History are new: tell us through Settings, Help, Report a problem if anything reads wrong.

## 0.1.7 (19 December 2026)

> Headline: Open source, and connected from anywhere
> Summary: demOS is now free software that anyone can read, check and improve. Phones and computers now reach each other from any network, with no shared Wi-Fi and no demOS server, and you can invite people with a link or QR code.
> Highlight: **Open to everyone.** Read the code, check how it works and contribute improvements.
> Highlight: **Connected from anywhere.** Your devices sync over Wi-Fi or mobile data through Tor, with no central server.
> Highlight: **Invite with a link or QR code.** In a private group each link works once, and a member approves who joins.
> Notice: Before you update | Save an account backup through Settings. Everyone in a place group needs 0.1.7.
> Notice: demOS now uses Tor | Devices reach each other through the Tor network. Where Tor is blocked, devices connect only when they share a network.
> Notice: A note about the Android link scanner | Through 0.1.6, the Android app scanned link codes with Google's ML Kit, which sent usage and performance data about the scanner to Google. It did not send what you scanned. 0.1.7 replaces it with a scanner that sends nothing.
> Record: https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.7-beta.10

**demOS is open source**

- demOS is now free software under the GNU Affero General Public License, version 3 or later. Anyone can read, check, change and share the code, and anyone who runs a changed version for others must share their changes too.
- Settings → About (and Notices on Android) says who made demOS, that it comes with no warranty, and where to get the source code for the exact version you have. Every installer and every copy you share with nearby devices carries the license and that link.
- Anyone can contribute under the published contribution guide, and security problems can be reported privately, as the security policy explains. Until a community of maintainers is established, the founder keeps final say over official releases and the update channel; the governance document explains how that hands over.

**Connected from anywhere**

- Phones and computers now reach each other through Tor, from any network: home Wi-Fi, mobile data or somewhere else. A group of phones works on its own, with no computer, no shared Wi-Fi and no demOS server. Devices on the same Wi-Fi still connect directly.
- Every device helps carry the network. **Support the network** (Settings, on by default) lets other people's devices reach yours to sync and find one another. Turn it off, or off on mobile data, to save battery and data; your own syncing continues.
- Your device's network address says nothing about who you are: it is not linked to your account anywhere.
- A new install finds the network through a starting point built into the app (for now, one always-on computer run by the steward), through a connection link someone shares with you, or through an invite.
- Phones keep their own groups in full and a share of other public groups, so storage stays small as demOS grows.
- Anonymous answers and ballots travel through two other devices over Tor before they reach the network, so no single device can link an answer to the person who sent it.

**Invite people**

- Open a group's settings (Rules & settings on the phone, the Settings tab on a computer) and choose **Invite people** for a link and a QR code.
- In a private group each link works once, for one person, and expires after 7 days. When someone uses it, you see their request and approve or decline it.
- In a public group the link takes people straight to the group, and you can share it as often as you like.
- To join, open Communities and choose **Join with an invite**: scan the code or paste the link.

**Groups that speak for a place**

- When you start a group, demOS now asks what kind of group it is and, where it matters, who the group aims to represent: its members, or everyone in a place with its own government (a city, county, state or province, country or tribal nation).
- A group that speaks for a place is a place group. Its decisions are advisory: every result says "Advisory: this shows the views of members who took part. It does not decide anything for" the place. Why? demOS cannot check where members live or that each account is a different person, and a few hundred members cannot speak for everyone in a city or country.
- Place groups are public and run fixed rules, so early members cannot make the group harder for newcomers. Decisions are a majority vote after three days of discussion, ballots are anonymous, and only the reminder settings can be changed. No role in a place group can be given powers.
- If a group speaks for a place without saying so, members can report it. Reports are shown on the group's page and in the moderation ledger, and the group's members vote on whether it becomes a place group.

**Faster and steadier**

- Phones in very busy private groups no longer keep re-checking the same records in the background. In our lab copy of a busy group, the phone went from constant full processor use to idle, and Roles opened in about 6 seconds instead of 100.
- Very large private votes no longer stall when one member's device issues many voting tokens at once. This works fully once everyone in the group has 0.1.7.
- On Android, the background-sync notice is now as quiet as Android allows, and you can hide it: Settings, Background sync, "Hide the background-sync notice". Syncing continues, and background sync no longer needs notification permission.
- On Android, automatic update downloads now wait for Wi-Fi, because an update is the whole app. To allow mobile data, turn on Settings, Share & updates, "Also download updates on mobile data". Installing from Settings works anywhere and tells you when it will use mobile data.
- A bio set on one of your devices now shows on the others, and the computer app can show and edit it.
- The Windows title bar now shows the version you are running, for example "demOS 0.1.7".

**Simpler group pages**

- The Propose, Discuss, Decide and Meet buttons are gone; a group's tabs already lead to the same places. Start a proposal from the Proposals tab or Create.
- A proposal's options box appears only in groups that decide by consent or majority, where options work.

**Privacy and safety**

- Android now scans link codes with a free scanner that runs on your phone. demOS no longer includes Google's ML Kit, which sent usage data to Google.
- Updates from nearby devices are accepted only when signed with the demOS release key.

**Limits to know**

- Two devices sync while both are online. A post waits until another member's device, or the starting point, is online.
- Anonymous answers and ballots need at least two other devices online to travel through.
- A join request goes to the device that made the invite link, so that device must be online with Support the network on.
- The first connection after opening demOS can take a minute while Tor connects.
- In countries that block Tor, devices connect only when they share a network.

**Before you update**

- Everyone in a place group needs 0.1.7. Earlier versions show a place group as an ordinary group and don't apply its fixed rules.
- Save an account backup from Settings first.

## 0.1.6 (16 December 2026)

> Headline: More ways to govern together
> Summary: Communities can now establish their own rules, develop proposals collaboratively, elect representatives and follow decisions through to completion.
> Also: We've also improved privacy, connectivity and performance across both applications.
> Highlight: **Decide on your own terms.** Choose how your community makes decisions and change your rules together.
> Highlight: **Develop ideas together.** Suggest improvements, explore alternatives and rank competing proposals.
> Highlight: **Stay accountable.** Establish responsibilities, revisit decisions and follow shared commitments.
> Notice: Before you update | Save an account backup through Settings. Everyone in your community will need 0.1.6 to use the new decision-making features.
> Notice: Global polls have been reset | Some of our test data unintentionally reached real devices. Because Global poll responses are anonymous, we had to reset all Global poll results. Please answer again if you previously participated.
> Record: https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.6-beta.9

**Before you update**

- Save an account backup through Settings.
- Everyone in your community will need to update to 0.1.6 to use the new decision-making features.
- Existing communities will retain their current rules until they choose to adopt the new ones.

**A note about Global polls**

During development, some of our test data unintentionally reached real devices. We've removed the test accounts and content, but because Global poll responses are anonymous, we couldn't distinguish test responses from genuine ones.

We've reset the affected results. If you've participated in Global polls, please answer them again.

We're sorry for the inconvenience.

**Make decisions on your own terms**

Your community can now establish and revise its own decision-making rules.

New communities begin with a process called consent. Members have an opportunity to raise objections anonymously. If nobody objects and there are no competing alternatives, the proposal passes. An objection brings the proposal to an anonymous vote.

Your community can change how it makes decisions while preserving fundamental protections for every member.

**Develop better proposals together**

Members can suggest improvements to proposals, and authors can accept or decline those suggestions. A declined suggestion can become an alternative for the community to consider.

When competing proposals emerge, members can rank their preferences, including the option to accept neither.

**Follow decisions through to completion**

Every decision now has a written outcome and a place in your community's shared records. You can establish responsibilities, schedule future reviews and formally challenge decisions within the applicable challenge period.

**Establish roles and elect representatives**

Communities can create roles, define their responsibilities and fill them through elections or random selection. Members can also remove representatives through an anonymous vote.

No role can give someone the authority to cast another member's vote.

**More control over your identity**

Your nickname is visible across your communities. You can also choose to share your real name within individual private communities.

If you previously set your name, demOS will give you an opportunity to review and change it.

**Staying connected**

Your devices can now find one another beyond your home Wi-Fi and continue supporting the network while demOS is locked.

Phones catch up faster after time away, and computers use less processing power.

**Know whether your vote arrived**

You can now see when a ballot is taking longer than expected to arrive. Ballots must arrive before voting closes to be counted, and demOS will tell you if yours didn't make it in time.

## 0.1.5 (7 December 2026)

> Headline: Updates arrive in the background
> Summary: Both apps now check for updates each day and let you decide when to install them. Nearby devices can also share updates without internet access.
> Record: https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.5-beta.8

- **Before you update.** On Android, allow notifications to see update alerts. You'll be asked to acknowledge Charter 1.2 one section at a time. The wording is unchanged. We removed the em dashes.
- **Getting updates.** demOS checks at 9 a.m. or the next time it runs. It downloads available updates in the background and asks before installing. Each app carries signed installers for both platforms so it can share them nearby. This brings the Windows download to about 155 MB.
- **Using Android.** Tap a Home row to expand it, swipe right to skip it or choose Dismiss after answering. When reporting a problem, Open email draft now includes your report in the message.
- **Global polls.** Drag options to rank them. We've removed the repeated advisory notices.

## 0.1.4 (6 December 2026)

> Headline: Easier reporting and Windows updates
> Summary: You can review a problem report and send it by email. Updating Windows from this version onward takes one fewer step.
> Record: https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.4-beta.6

- **Updating from 0.1.3.** If the Windows installer asks, choose "Do not uninstall". Future updates started from 0.1.4 skip that question.
- **Report a problem** opens an email draft to the Beta team. You choose what to attach and send it yourself.
- Look for the blue demOS pillar on your Android home screen.

## 0.1.3 (6 December 2026)

> Headline: One place to check for updates
> Summary: In Settings, choose **Check for updates**. demOS checks GitHub first, then looks for nearby demOS devices on your Wi-Fi.
> Record: https://github.com/Worldsquaredev/demOS-releases/releases/tag/v0.1.3-beta.4

**For people using 0.1.0 or 0.1.1.** This release required a one-time manual installation.

## 0.1.2 (5 December 2026)

> Headline: Checking downloads before you install
> Summary: Both apps now check GitHub for signed updates. Windows opens directly into demOS.
> Provenance: We reconstructed these notes from the project history because the original release notes are no longer available on GitHub.

Before keeping an update, demOS checks that the download's size and digital fingerprint match the signed release information. The Windows app no longer includes the website.

## 0.1.1 (5 December 2026)

> Headline: Start on Home
> Summary: After setup, both apps now open on Home. Look for **Global** to find the polls open to everyone on demOS.
> Provenance: We reconstructed these notes from the project history because the original release notes are no longer available on GitHub.

## 0.1.0 (5 December 2026)

> Headline: The first Windows and Android Beta
> Summary: The first Beta introduced communities, proposals, polls, elections and anonymous voting.
> Provenance: We reconstructed these notes from the project history because the original release notes are no longer available on GitHub.

The release included 20 built-in global polls. You could back up your account and sync information between your own devices and nearby devices.
