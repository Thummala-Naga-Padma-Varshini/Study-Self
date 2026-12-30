import { AlertCircle, CheckCircle2, Clock, Loader2 } from 'lucide-react';
import type { DocStatus } from '../types.ts';

export function DocStatusText({ status }: { status: DocStatus }) {
  if (status === 'indexed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E5641] dark:text-[#6FC2A4] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Indexed
      </span>
    );
  }
  if (status === 'processing') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#245B7A] dark:text-[#78B9DF] whitespace-nowrap">
        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
        Processing
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B42318] dark:text-[#F28A82] whitespace-nowrap">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#925713] dark:text-[#E8B96A] whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      Uploaded
    </span>
  );
}
