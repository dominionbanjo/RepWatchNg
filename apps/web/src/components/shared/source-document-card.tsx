import { ExternalLink, FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DataSourceBadge } from "@/components/shared/data-source-badge";
import { formatDate } from "@/lib/format";

export interface SourceDocumentCardProps {
  title: string;
  publisherName: string;
  sourceType?: string;
  capturedAt?: Date | string;
  href?: string;
  className?: string;
}

/** Card for one source document behind a record (provenance display). */
function SourceDocumentCard({
  title,
  publisherName,
  sourceType,
  capturedAt,
  href,
  className,
}: SourceDocumentCardProps) {
  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-start gap-3 space-y-0 pb-2">
        <FileText className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0">
          <CardTitle className="truncate text-sm">{title}</CardTitle>
          <CardDescription>
            {publisherName}
            {capturedAt ? ` · captured ${formatDate(capturedAt)}` : ""}
          </CardDescription>
        </div>
      </CardHeader>
      <CardContent className="flex items-center justify-between gap-3">
        <DataSourceBadge sourceName={publisherName} sourceType={sourceType} href={href} />
        {href ? (
          <Button asChild variant="ghost" size="sm">
            <a href={href} target="_blank" rel="noreferrer">
              Open document
              <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}

export { SourceDocumentCard };
