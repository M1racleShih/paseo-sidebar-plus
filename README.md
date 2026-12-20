# Sidebar+ (Dev) · Multi-host

Switch hosts above the search box to see each host’s own groups, colors, icons and ordering. **All** shows a read-only section for each host. Your device remembers the selection when you reopen Paseo.

This experimental branch is based on [Sidebar+ v0.5.2](https://github.com/finly/paseo-sidebar-plus/releases/tag/v0.5.2) and includes the [workspace title color option](https://github.com/finly/paseo-sidebar-plus/pull/39). It has been tested with Paseo 0.21.3 and 0.22.1 using Web, Linux desktop and an Android emulator. Other versions and physical phones need separate verification.

**Your sidebar, organized. See every status at a glance.**

![Sidebar+ for Paseo: groups and subgroups, with status, pull requests, checks, diff stats, and services on every row](assets/00-thumbnail.png)

Sidebar+ puts your Paseo projects in groups and subgroups, and shows status, pull requests, checks, diff stats, and services on every workspace row.

https://github.com/user-attachments/assets/3d32fc54-c547-4ff6-aab1-5a94cf61741d

- **Remember the branch, but forgot the workspace?** Search by branch, project, label, or host.
- **Too many projects?** Put them in groups and subgroups with colors and icons.
- **Collapsed a project?** Its status dot still tells you when a workspace needs input.
- **PRs merged?** Select those workspaces and archive them together.

![Sidebar+ grouped by project, with Pinned, status, pull requests, checks, and services](assets/01-hero.png)

## Try it with existing Dev installations

1. Check the active installation ID on each host. Use **`sidebar-plus-dev`** on every host. The manifest defaults to `sidebar-plus`, which has separate settings. If only the standard plugin has your groups, stop and check the installation before changing anything.
2. Back up the Dev code, installation record, settings and icons on each host. Stage the same revision on every host. Keep the original directories for rollback. Use the installation manager’s update procedure if it manages your copy.
3. Reload the Dev plugin on each host. In the client, review the plugin permissions for each host and choose **Sidebar+ (Dev)** in **Settings > Sidebar**.
4. Switch between two hosts, then choose **All**. Verify each layout and open a workspace from each section. Reopen the app to verify your selection.

An older copy can register the shared sidebar first and hide the switcher. Check the actual code revision on both hosts even if the displayed versions match. To roll back, restore the previous code under the same installation ID and reload it. Removing the plugin can delete its settings.

## Why Sidebar+

- **Stop clicking into workspaces.** PR state and checks sit right in the row.
- **Know what's running.** Services and ports, at a glance.
- **Set it up once.** Your layout follows you to every device.
- **Make it fit.** Move fields, shrink rows, or go roomy.

## Organize

- **Groups and subgroups**, one level deep, each with a color and an icon or emoji.
- **Drag and drop** groups, subgroups, projects, and Pinned. Long-press on touch.
- **Order** workspaces by name, last activity, or creation date, or drag them into a manual order saved per project.
- **Caps** per section: show the newest few workspaces and hide ones untouched for a set number of days. The rest sit behind a Show more row.
- **Open top workspace**, optional: a click on a project name opens its top workspace.
- **Paseo project icons**, optional: project names show the icon Paseo uses for the project, uploaded in its project settings or found in the repository. Projects without one keep their Sidebar+ icon.
- **Pinned** section with its own color and icon.
- **Collapse** groups and projects. They show a count, plus a status dot when work needs attention or is running. Collapse all in the header folds or opens every section, and sections can start collapsed.

![Group editor with colors, icons, and an emoji](assets/03-group-editor.png)

![Collapsed groups and projects with counts and status dots](assets/02-collapsed.png)

## See at a glance

- **Status** for running, needs input, attention, done, and failed.
- **Pull request** number and state: open, draft, merged, or closed. Press it to open the PR.
- **Checks** as passed, pending, or failed count. Show them with text, as an icon only, or hide them.
- **Diff stats**, **running services** (with ports when available), and **labels**.
- **Running agents** per workspace, sub-agents included, on by default. Press the count to list them and open one.
- **Last activity** time, on by default.
- **Row title** from the workspace title, name, or branch. In Display preferences, turn on **Use project colors for workspace titles** to match each title to its project name.
- **Background workspaces** stay hidden unless you turn them on.
- **Compact rows** that shrink to one line when there is nothing more to show.

![Grouped by status, with pull requests, checks, diff stats, and services on each row](assets/05-group-by-status.png)

## Find

- **Search** by title, branch, project, label, or host. The search field can be turned off.
- **Filters** by project or label within the selected host.
- **Jump to current** brings the open workspace back into view.
- **Jump to latest** brings the most recently active workspace into view.
- **Sticky headings** on web and desktop.
- **Group by** project, status, or label.

![Search matching across groups, with Jump to current](assets/06-search.png)

## Act

- **Workspace menu:** copy path or branch, rename, pin, labels, archive.
- **Group menu:** edit, new subgroup, move a subgroup to another group or make it top-level, collapse or expand all, delete.
- **Project:** start a workspace with the **+** button. Open its menu to move or style the project, copy its path, or archive workspaces.

![Workspace menu](assets/07-workspace-menu.png)

![Labels picker](assets/08-labels-picker.png)

## Bulk archive

- **Quick picks:** Done, PR merged, Idle > 7 days, All, None.
- **Unselected by default:** running, needs input, pinned, and currently open workspaces, and those with an open or draft PR. You can still pick them.
- **Live progress** with cancel and a failure summary.

![Bulk archive sheet](assets/09-bulk-archive.png)

## Multi-host

- **One host** shows its own editable layout. A device with a single host keeps the familiar layout.
- **All** lets you search and open workspaces across hosts. Matching names and Git remotes stay separate. Choose a host before editing, sorting or archiving.
- **Unavailable hosts** keep their place. Retry after reconnecting or checking that the same Dev build is allowed on that host.

## Your language, your theme

- **9 languages:** English, Chinese (Simplified), Japanese, Korean, Spanish, French, Portuguese (Brazil), Russian, and Arabic.
- **Theme colors** match Paseo in light and dark.

## What syncs

- **Per host** — groups and subgroups, project, workspace and Pinned order, colors, icons and display preferences.
- **On this device** — selected host or All, filters and collapsed sections. Search queries stay in memory for the session.

## Settings

Open **Display preferences** with the sliders button to choose row fields, adjust density, or filter by project or label. Select the host above the search box.

![Display preferences](assets/04-display-preferences.png)

## Development

```bash
npm ci --ignore-scripts
npm run typecheck
node --test tests/host-channel.test.mjs
./scripts/package-dev.sh
```

Use Node 24 or later and a full Git checkout. The packaging script uses Bash, Git, tar, unzip and GNU coreutils. It verifies the ZIP and Dev patch against committed plugin files and writes them to `dist/`. It does not install or reload a plugin.

See the [isolated regression guide](tests/integration/README.md) for upgrade and rollback checks. The host switcher depends on authorized plugin instances sharing a client runtime and registering the sidebar dynamically. Recheck those behaviors before upgrading Paseo.

## License

[MIT](LICENSE)
