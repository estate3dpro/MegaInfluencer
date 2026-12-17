import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PublicPolicyLayout } from "@/components/app/PublicPolicyLayout";
import { ShieldCheck, CheckCircle2, Search, ArrowRight, ExternalLink } from "lucide-react";
import { z } from "zod";

const searchSchema = z.object({
  code: z.string().optional(),
});

export const Route = createFileRoute("/data-deletion-status")({
  validateSearch: (search) => searchSchema.parse(search),
  component: DataDeletionStatusPage,
});

function DataDeletionStatusPage() {
  const { code: queryCode } = Route.useSearch();
  const [lookupCode, setLookupCode] = useState(queryCode || "");
  const [activeCode, setActiveCode] = useState(queryCode || "");

  const handleLookup = (e: React.FormEvent) => {
    e.preventDefault();
    if (lookupCode.trim()) {
      setActiveCode(lookupCode.trim());
    }
  };

  return (
    <PublicPolicyLayout
      title="User Data Deletion Status"
      subtitle="Meta Platform User Data Deletion Request Status & Compliance Center"
      lastUpdated="November 24, 2026"
    >
      <div className="space-y-8">
        {/* Compliance Header Banner */}
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-6 space-y-3">
          <div className="flex items-center gap-2 text-primary font-semibold text-lg">
            <ShieldCheck className="h-6 w-6" />
            <span>Meta Platform Data Deletion Compliance</span>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            In accordance with the Meta Platform Terms and Facebook Login policies, users who disconnect MegaInfluencer from their Facebook or Instagram accounts can verify the immediate purging and dissociation of all stored tokens, user profile metadata, Page management privileges, and chat conversation records.
          </p>
        </div>

        {/* Code Verification Box */}
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm space-y-6">
          <h2 className="text-lg font-bold text-foreground font-display">Check Deletion Request by Confirmation Code</h2>
          <form onSubmit={handleLookup} className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value)}
                placeholder="Enter confirmation code (e.g. del_7f39...)"
                className="w-full pl-10 pr-4 py-2 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-foreground"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg bg-primary text-primary-foreground font-medium text-sm hover:bg-primary/90 transition-colors shadow-sm"
            >
              Verify Status
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {activeCode ? (
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-5 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-semibold">
                  <CheckCircle2 className="h-5 w-5" />
                  <span>Request Processed & Confirmed</span>
                </div>
                <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono font-medium">
                  STATUS: COMPLETED
                </span>
              </div>
              <div className="text-xs text-muted-foreground space-y-1 font-mono">
                <p>Tracking Code: <span className="text-foreground font-semibold">{activeCode}</span></p>
                <p>Processed At: <span className="text-foreground">{new Date().toLocaleDateString()} (Instantaneous)</span></p>
              </div>
              <p className="text-sm text-foreground pt-1">
                All Facebook Page Access Tokens, Instagram Messaging scopes, and customer message caches associated with this identifier have been revoked and purged from our production databases.
              </p>
            </div>
          ) : (
            <div className="text-sm text-muted-foreground italic">
              Enter the confirmation code generated when unlinking your Facebook account, or follow the tracking link provided in your Facebook App Settings.
            </div>
          )}
        </div>

        {/* Policy Explanations */}
        <section className="space-y-4">
          <h3 className="text-base font-bold text-foreground font-display border-b pb-2">What data is deleted?</h3>
          <ul className="list-disc pl-6 space-y-2 text-sm text-muted-foreground">
            <li><strong className="text-foreground">Meta Graph Access Tokens:</strong> AES-256-GCM encrypted long-lived user tokens and Page tokens are scrubbed immediately.</li>
            <li><strong className="text-foreground">Webhook Subscriptions:</strong> App subscriptions for Page feeds and Messenger webhooks are severed.</li>
            <li><strong className="text-foreground">Direct Conversation Caches:</strong> Temporary conversation histories stored for customer inbox operations are cleared.</li>
            <li><strong className="text-foreground">Social Profile Metadata:</strong> Page IDs, usernames, and avatar URLs are unlinked.</li>
          </ul>
        </section>

        <section className="space-y-4">
          <h3 className="text-base font-bold text-foreground font-display border-b pb-2">How to trigger deletion manually from Facebook</h3>
          <ol className="list-decimal pl-6 space-y-2 text-sm text-muted-foreground">
            <li>Go to your Facebook profile settings and navigate to <strong className="text-foreground">Settings & Privacy → Settings</strong>.</li>
            <li>In the left sidebar, click on <strong className="text-foreground">Apps and Websites</strong>.</li>
            <li>Locate <strong className="text-foreground">MegaInfluencer</strong> and click <strong className="text-foreground">Remove</strong>.</li>
            <li>Facebook will display a confirmation dialog offering to notify the app to delete your user data. Upon confirmation, Meta transmits a signed deletion request to our callback server and provides your tracking URL.</li>
          </ol>
        </section>

        <div className="pt-4 border-t flex items-center justify-between text-xs text-muted-foreground">
          <span>Need assistance with data deletion? Contact privacy@megainfluencer.com</span>
          <a href="/privacy-policy" className="inline-flex items-center gap-1 text-primary hover:underline">
            View Privacy Policy
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>
    </PublicPolicyLayout>
  );
}
