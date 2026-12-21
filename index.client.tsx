import type { PluginClientContext } from "@getpaseo/plugin/client";
import { join, sharedChannel } from "./client/host-channel";
import { readPreview } from "./client/host-preview";
import { HostView } from "./client/host-view";
import { messages } from "./client/i18n";

export default function contribute(client: PluginClientContext) {
  const channel = sharedChannel();
  const searches = new Map<string, string>();
  let hostId = "";
  return join(channel, {
    async identify() {
      const { self } = await client.paseo.hosts.list();
      hostId = self.serverId;
      return hostId;
    },
    register(token) {
      return client.addSidebarView({
        id: "sidebar-plus",
        title: messages.message("view.title"),
        description: messages.message("view.description"),
        Component: (props) => <HostView {...props} channel={channel} token={token} searches={searches} />,
      });
    },
    read: (request) => readPreview(client, hostId, request),
  });
}
