# XLDF Launcher Privacy Policy

Updated December 14, 2026. This policy covers the XLDF Launcher desktop application, maintained by [MaksymXLDF](https://github.com/MaksymXLDF). It describes the behavior of release 1.4.6 and its updater.

## Data stored on your device

XLDF Launcher keeps your saved nicknames, language and launch settings, local skin library, recent mod download history, and launcher and game logs on your device. Your selected Minecraft folder stores your worlds, mods, and other game files. The launcher uses these files to remember your choices, start the game, and help you troubleshoot. The project does not operate an account or analytics server for the launcher. The launcher does not automatically send your local files or logs to the maintainer.

## Play statistics

XLDF Launcher records the start and end times of Minecraft sessions and counts files successfully installed by its built-in Modrinth downloader, including dependencies. It uses these records to show your playtime, download charts, longest session, and most played day. Time in the launcher before Minecraft opens is excluded. Statistics stay in `play-stats.json` in the local launcher data folder. Records outside the 35-day history are removed from the statistics file when it is next saved. The launcher does not upload these records.

## Launcher online count

If the online service is configured for your build, the Statistics tab can request public totals for sessions in the launcher and in Minecraft. The **Count me as online** setting is on by default. You can switch it off in Statistics and still see the totals. The launcher keeps your saved choice after an update.

While enabled, the launcher sends a randomly generated installation identifier and a status indicating whether the launcher or Minecraft is open. The launcher keeps the identifier in its local data folder and reuses it after a restart so the same installation counts once. The service records when the session expires and returns aggregate counts to viewers. It does not receive your nickname, Microsoft account, Minecraft version, world, playtime history, or mod download history.

You can turn sharing off at any time in Statistics. Inactive sessions stop counting within six minutes of their last update and are periodically deleted from the live database. Cloudflare hosts the counter and stores active session records in D1 and processes network information, such as your IP address, to deliver requests and limit abuse. See the [Cloudflare Privacy Policy](https://www.cloudflare.com/privacypolicy/).

## Network connections

When you choose to download a game, the launcher contacts the providers needed for that download, as described below. The Statistics tab controls whether your launcher contributes to the public online count.

| Service | When it is used and what it receives |
| --- | --- |
| GitHub | Builds with the updater enabled check the project's GitHub Releases at startup. They can download and install a newer update after verifying the signed release metadata. A manual update check in Settings uses GitHub Releases as well. GitHub also hosts the Java runtime archives the launcher may download. [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) |
| Minecraft, Microsoft, and Xbox services | The launcher checks Mojang for newly released game versions at startup. Starting a game can request the selected version's files and libraries from Mojang or Microsoft. If you use a supported Microsoft sign-in or an existing signed-in profile, Microsoft and Xbox process the requests needed to authenticate and retrieve your Minecraft profile. If Microsoft asks for your password, you enter it on Microsoft's website. The launcher can retain an encrypted session containing your Minecraft profile name and ID and a Microsoft refresh token in your local launcher data. A skin you choose to apply may be sent to Minecraft Services with your session or uploaded by you on Minecraft.net. [Microsoft Privacy Statement](https://www.microsoft.com/en-us/privacy/privacystatement) |
| Modrinth | Opening the Mods catalog, searching, checking compatibility, or downloading a mod makes requests to Modrinth and its file hosts. Requests may include your search text, project identifiers, selected loader, and compatible or installed Minecraft version numbers used to find matching files. The launcher keeps a history of recent successful mod downloads locally. [Modrinth Privacy Policy](https://modrinth.com/legal/privacy) |
| Discord | When the Discord desktop app is running and available, XLDF Launcher automatically sends Rich Presence information to it through a local connection. This includes menu or in-game status, the active game version and loader while playing, and a start time. Discord uses its own activity privacy settings to control who can see this status. You can prevent the local connection by closing Discord completely. [Discord Privacy Policy](https://discord.com/privacy) |
| Java, mod loaders, and libraries | The launcher checks official mod loader catalogs at startup and requests files from the relevant repositories when needed for your selected game configuration. These include Eclipse Temurin archives hosted by GitHub, Fabric, Quilt, Minecraft Forge, NeoForge, OptiFine, and Maven Central. The provider receives requests for the relevant files or versions. [Eclipse Foundation Privacy Policy](https://www.eclipse.org/legal/privacy/), [OptiFine Privacy Policy](https://optifine.net/privacy), [Sonatype Privacy Policy](https://www.sonatype.com/privacy-policy) |

Services that receive a network request may also receive its source IP address, request time, and standard connection information. Third-party services, mods, and multiplayer servers you use may handle data under their own terms and privacy policies.

## Your choices and contact

You can remove saved nicknames and imported skins in the launcher. Local settings, histories, and logs can be cleared by removing the relevant files from the launcher data folder. Uninstalling the launcher may leave its data and your Minecraft files on disk. To remove them, delete the corresponding folders after backing up any worlds you want to keep.

For questions about this policy, contact the maintainer through the [XLDF Launcher GitHub issue tracker](https://github.com/MaksymXLDF/XLDFLauncher/issues). Issues are public, so keep account credentials and unredacted logs out of your post.
