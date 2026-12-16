import crypto from 'crypto';

export const SENSITIVE_TOOLS = new Set([
  'call_user_on_whatsapp',
  'send_whatsapp_message',
  'control_android_device',
  'update_remote_settings',
  'trigger_authorized_mesh_node',
  'social_publish_post',
]);

interface PendingApproval {
  resolve: (approved: boolean) => void;
  timer: NodeJS.Timeout;
}

const pending = new Map<string, PendingApproval>();
const APPROVAL_TIMEOUT_MS = 60_000;

export function describeAction(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'call_user_on_whatsapp':
      return `Place outbound call (${String(args.reason || 'ZARA Call')}) to ${String(
        args.phone_number || 'default number',
      )}`;
    case 'send_whatsapp_message':
      return `Send WhatsApp message to ${String(args.phone_number || 'default recipient')}: "${String(
        args.message || '',
      ).slice(0, 80)}"`;
    case 'control_android_device':
      return `Run Android device action "${String(args.action || 'get_status')}"${
        args.target ? ` on ${String(args.target)}` : ''
      }`;
    case 'update_remote_settings':
      return 'Modify remote access & Android permission switches';
    case 'trigger_authorized_mesh_node':
      return `Send authorized ${String(args.mode || 'ping')} ("${String(args.command || 'status')}") to node "${String(
        args.node || 'selected node',
      )}"`;
    case 'social_publish_post':
      return `Publish social media campaign post${args.post_id ? ` (${String(args.post_id)})` : ''} to connected social accounts`;
    case 'pc_open_app':
      return `Open PC software/URL: "${String(args.app || '')}"${args.file_or_arg ? ` with "${String(args.file_or_arg)}"` : ''}`;
    case 'pc_close_app':
      return `${args.force ? 'Force close' : 'Close'} PC software: "${String(args.target || '')}"`;
    case 'pc_gui_action':
      return `Run keyboard/mouse GUI steps inside PC software (${Array.isArray(args.steps) ? args.steps.length : 1} step(s))`;
    case 'pc_automate_goal':
      return `Operate PC software with AI Screen Vision for goal: "${String(args.goal || '').slice(0, 100)}"`;
    case 'pc_write_file':
      return `Write local PC file: "${String(args.path || '')}"`;
    case 'pc_run_command':
      return `Execute PC terminal/PowerShell command: "${String(args.command || '').slice(0, 90)}"`;
    default:
      return `Execute tool ${name}`;
  }
}

export function makeApprovalRequester(
  sendApprovalEvent: (payload: { id: string; tool: string; summary: string }) => void,
): (tool: string, summary: string) => Promise<boolean> {
  return (tool: string, summary: string) => {
    const id = crypto.randomUUID().slice(0, 12);
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        resolve(false);
      }, APPROVAL_TIMEOUT_MS);

      pending.set(id, { resolve, timer });
      try {
        sendApprovalEvent({ id, tool, summary });
      } catch {
        clearTimeout(timer);
        pending.delete(id);
        resolve(false);
      }
    });
  };
}

export function resolveApproval(id: string, approve: boolean): boolean {
  const entry = pending.get(id);
  if (!entry) return false;
  clearTimeout(entry.timer);
  pending.delete(id);
  entry.resolve(approve);
  return true;
}
