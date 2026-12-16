import {
  Brain,
  Cog,
  Database,
  FileText,
  Globe,
  Inbox,
  Layers,
  RefreshCw,
  Server,
  Shield,
  type LucideIcon,
} from "lucide-react";
import type { NodeKind } from "@/lib/scene/schema";

export const NODE_KIND_META: Record<NodeKind, { label: string; Icon: LucideIcon }> = {
  client: { label: "Client", Icon: Globe },
  server: { label: "Server", Icon: Server },
  middleware: { label: "Middleware", Icon: Shield },
  database: { label: "Database", Icon: Database },
  cache: { label: "Cache", Icon: Layers },
  queue: { label: "Queue", Icon: Inbox },
  service: { label: "Service", Icon: Cog },
  process: { label: "Process", Icon: RefreshCw },
  data: { label: "Data", Icon: FileText },
  model: { label: "Model", Icon: Brain },
};
