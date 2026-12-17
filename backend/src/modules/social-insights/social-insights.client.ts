import { config } from '../../config/env.js';

const graphVersion = config.metaFacebookGraphVersion || 'v21.0';
const graphBase = `https://graph.facebook.com/${graphVersion}`;

export interface MetricItem {
  name: string;
  title?: string;
  description?: string;
  value: number | null;
  period: string;
  isAvailable: boolean;
  unavailableReason?: string;
}

export interface AccountInsightsResult {
  platform: 'FACEBOOK' | 'INSTAGRAM';
  targetId: string;
  metrics: MetricItem[];
}

/**
 * Fetches native Page Insights from Meta Graph API v21.0.
 * Requires 'read_insights' and 'pages_read_engagement'.
 */
export async function fetchFacebookPageInsights(
  pageId: string,
  pageToken: string,
  period = 'day'
): Promise<AccountInsightsResult> {
  const cleanToken = pageToken.trim();
  const metricList = [
    'page_impressions',
    'page_post_engagements',
    'page_views_total',
    'page_daily_follows_unique',
  ];

  const url = new URL(`${graphBase}/${encodeURIComponent(pageId)}/insights`);
  url.searchParams.set('metric', metricList.join(','));
  url.searchParams.set('period', period);
  url.searchParams.set('access_token', cleanToken);

  const metrics: MetricItem[] = [];

  try {
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) });
    const json = await res.json().catch(() => ({}));

    if (res.ok && Array.isArray((json as any).data)) {
      const dataItems = (json as any).data;
      for (const item of dataItems) {
        const latestVal = item.values && item.values.length > 0
          ? item.values[item.values.length - 1]?.value
          : null;

        metrics.push({
          name: item.name,
          title: item.title || item.name,
          description: item.description,
          value: typeof latestVal === 'number' ? latestVal : null,
          period: item.period || period,
          isAvailable: typeof latestVal === 'number',
        });
      }
    } else {
      // Graceful fallback for unreturned metrics
      const errorMsg = (json as any)?.error?.message || 'Meta API returned no data for this Page.';
      for (const m of metricList) {
        metrics.push({
          name: m,
          value: null,
          period,
          isAvailable: false,
          unavailableReason: errorMsg,
        });
      }
    }
  } catch (err: any) {
    for (const m of metricList) {
      metrics.push({
        name: m,
        value: null,
        period,
        isAvailable: false,
        unavailableReason: err.message || 'Meta API insights endpoint unreachable.',
      });
    }
  }

  return {
    platform: 'FACEBOOK',
    targetId: pageId,
    metrics,
  };
}

/**
 * Fetches native Instagram Business Account Insights from Meta Graph API v21.0.
 * Requires 'instagram_business_manage_insights' scope.
 */
export async function fetchInstagramAccountInsights(
  igUserId: string,
  accessToken: string,
  period = 'day'
): Promise<AccountInsightsResult> {
  const cleanToken = accessToken.trim();
  const metricList = ['impressions', 'reach', 'profile_views'];

  const url = new URL(`${graphBase}/${encodeURIComponent(igUserId)}/insights`);
  url.searchParams.set('metric', metricList.join(','));
  url.searchParams.set('period', period);
  url.searchParams.set('metric_type', 'total_value');
  url.searchParams.set('access_token', cleanToken);

  const metrics: MetricItem[] = [];

  try {
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) });
    const json = await res.json().catch(() => ({}));

    if (res.ok && Array.isArray((json as any).data)) {
      const dataItems = (json as any).data;
      for (const item of dataItems) {
        let val: number | null = null;
        if (typeof item.total_value?.value === 'number') {
          val = item.total_value.value;
        } else if (Array.isArray(item.values) && item.values.length > 0) {
          val = item.values[item.values.length - 1]?.value ?? null;
        }

        metrics.push({
          name: item.name,
          title: item.title || item.name,
          description: item.description,
          value: val,
          period: item.period || period,
          isAvailable: typeof val === 'number',
        });
      }
    } else {
      const errorMsg = (json as any)?.error?.message || 'Meta requires at least 100 followers to display Instagram account insights.';
      for (const m of metricList) {
        metrics.push({
          name: m,
          value: null,
          period,
          isAvailable: false,
          unavailableReason: errorMsg,
        });
      }
    }
  } catch (err: any) {
    for (const m of metricList) {
      metrics.push({
        name: m,
        value: null,
        period,
        isAvailable: false,
        unavailableReason: err.message || 'Instagram Graph insights unreachable.',
      });
    }
  }

  return {
    platform: 'INSTAGRAM',
    targetId: igUserId,
    metrics,
  };
}

/**
 * Fetches native Instagram Media item Insights (reach, impressions, saved, shares).
 * Requires 'instagram_business_manage_insights' scope.
 */
export async function fetchInstagramMediaInsights(
  mediaId: string,
  accessToken: string
): Promise<AccountInsightsResult> {
  const cleanToken = accessToken.trim();
  const metricList = ['reach', 'impressions', 'saved', 'shares'];

  const url = new URL(`${graphBase}/${encodeURIComponent(mediaId)}/insights`);
  url.searchParams.set('metric', metricList.join(','));
  url.searchParams.set('access_token', cleanToken);

  const metrics: MetricItem[] = [];

  try {
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) });
    const json = await res.json().catch(() => ({}));

    if (res.ok && Array.isArray((json as any).data)) {
      for (const item of (json as any).data) {
        const val = item.values?.[0]?.value ?? null;
        metrics.push({
          name: item.name,
          title: item.title || item.name,
          value: typeof val === 'number' ? val : null,
          period: 'lifetime',
          isAvailable: typeof val === 'number',
        });
      }
    } else {
      const errorMsg = (json as any)?.error?.message || 'Media insights unavailable for this post type.';
      for (const m of metricList) {
        metrics.push({
          name: m,
          value: null,
          period: 'lifetime',
          isAvailable: false,
          unavailableReason: errorMsg,
        });
      }
    }
  } catch (err: any) {
    for (const m of metricList) {
      metrics.push({
        name: m,
        value: null,
        period: 'lifetime',
        isAvailable: false,
        unavailableReason: err.message,
      });
    }
  }

  return {
    platform: 'INSTAGRAM',
    targetId: mediaId,
    metrics,
  };
}
