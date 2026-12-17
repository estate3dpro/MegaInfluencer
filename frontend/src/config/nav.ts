import {
  Activity,
  BadgePercent,
  BarChart3,
  Blocks,
  Boxes,
  Building2,
  CircleDollarSign,
  Compass,
  CreditCard,
  FileBarChart,
  Filter,
  Gauge,
  Gift,
  HelpCircle,
  Users2,
  Instagram,
  LayoutDashboard,
  Link2,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Package,
  Receipt,
  Send,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Store,
  Store as StoreIcon,
  UserCog,
  UserRound,
  Video,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@/features/auth/types";

export type { Role } from "@/features/auth/types";

export type NavItem = { title: string; url: string; icon: LucideIcon };
export type NavGroup = { label: string; items: NavItem[] };

export const roleMeta: Record<
  Role,
  { name: string; badge: string; home: string; person: string; org: string; tagline: string }
> = {
  influencer: {
    name: "Influencer",
    badge: "Creator",
    home: "/influencer/dashboard",
    person: "Meera Kapoor",
    org: "Creator workspace",
    tagline: "Grow your storefront, campaigns and earnings",
  },
  "store-admin": {
    name: "Store Admin",
    badge: "Brand",
    home: "/store-admin/dashboard",
    person: "Aarav Shah",
    org: "Urban Threads",
    tagline: "Commerce, creators and attribution in one place",
  },
  admin: {
    name: "Platform Admin",
    badge: "Platform",
    home: "/admin/dashboard",
    person: "Ananya Sharma",
    org: "Platform HQ",
    tagline: "Ecosystem governance, finance and health",
  },
};

export const influencerNav: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { title: "Dashboard", url: "/influencer/dashboard", icon: LayoutDashboard },
      { title: "Platform Analytics", url: "/influencer/analytics", icon: BarChart3 },
      { title: "Profile", url: "/influencer/profile", icon: UserRound },
    ],
  },
  {
    label: "Grow",
    items: [
      { title: "Discover", url: "/influencer/discover", icon: Compass },
      { title: "Instagram Automation", url: "/influencer/instagram-automation", icon: Instagram },
      { title: "Instagram Direct Chat", url: "/influencer/instagram-chat", icon: MessageCircle },
    ],
  },
  {
    label: "Sell",
    items: [
      { title: "My Store", url: "/influencer/store", icon: Store },
      { title: "Products", url: "/influencer/products", icon: Package },
      { title: "Links", url: "/influencer/links", icon: Link2 },
      { title: "Orders", url: "/influencer/orders", icon: ShoppingBag },
      { title: "Earnings", url: "/influencer/earnings", icon: Wallet },
    ],
  },
  {
    label: "Docs & Support",
    items: [
      { title: "Docs & Video Tutorials", url: "/influencer/help", icon: Video },
    ],
  },
];

export const storeAdminNav: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { title: "Dashboard", url: "/store-admin/dashboard", icon: LayoutDashboard },
      { title: "Analytics", url: "/store-admin/analytics", icon: BarChart3 },
      { title: "Reports", url: "/store-admin/reports", icon: FileBarChart },
    ],
  },
  {
    label: "Commerce",
    items: [
      { title: "Products", url: "/store-admin/products", icon: Package },
      { title: "Collections", url: "/store-admin/collections", icon: Boxes },
      { title: "Orders", url: "/store-admin/orders", icon: ShoppingCart },
      { title: "Customers", url: "/store-admin/customers", icon: Users2 },
      { title: "Customer Referrals", url: "/store-admin/customer-referrals", icon: Gift },
      { title: "Discounts", url: "/store-admin/discounts", icon: BadgePercent },
    ],
  },
  {
    label: "Creators",
    items: [
      { title: "Creators", url: "/store-admin/creators", icon: Sparkles },
      { title: "All Creators", url: "/store-admin/creator-directory", icon: Users2 },
      { title: "Campaigns", url: "/store-admin/campaigns", icon: Megaphone },
      { title: "Affiliate", url: "/store-admin/affiliate", icon: Filter },
      { title: "Commissions", url: "/store-admin/commissions", icon: CircleDollarSign },
      { title: "Social Inbox", url: "/store-admin/instagram-chat", icon: MessageCircle },
      { title: "Facebook Comments", url: "/store-admin/facebook-comments", icon: MessageSquare },
      { title: "Social Publishing", url: "/store-admin/publishing", icon: Send },
      { title: "Social Insights", url: "/store-admin/social-insights", icon: BarChart3 },
      { title: "Instagram Partner Studio", url: "/store-admin/instagram-partner", icon: Instagram },
    ],
  },
  {
    label: "Setup & Docs",
    items: [
      { title: "Store", url: "/store-admin/store", icon: StoreIcon },
      { title: "Integrations", url: "/store-admin/integrations", icon: Blocks },
      { title: "Settings", url: "/store-admin/settings", icon: Settings },
      { title: "Docs & Video Tutorials", url: "/store-admin/help", icon: Video },
    ],
  },
];

export const adminNav: NavGroup[] = [
  {
    label: "Command center",
    items: [
      { title: "Dashboard", url: "/admin/dashboard", icon: LayoutDashboard },
      { title: "Analytics", url: "/admin/analytics", icon: BarChart3 },
      { title: "Attribution", url: "/admin/attribution", icon: Filter },
      { title: "System", url: "/admin/system", icon: Activity },
    ],
  },
  {
    label: "Ecosystem",
    items: [
      { title: "Influencers", url: "/admin/influencers", icon: Sparkles },
      { title: "All Creators", url: "/admin/creators", icon: Users2 },
      { title: "Stores", url: "/admin/stores", icon: StoreIcon },
      { title: "Campaigns", url: "/admin/campaigns", icon: Megaphone },
      { title: "Orders", url: "/admin/orders", icon: ShoppingCart },
      { title: "Instagram Partner Studio", url: "/admin/instagram-partner", icon: Instagram },
    ],
  },
  {
    label: "Settings & Docs",
    items: [
      { title: "Settings", url: "/admin/settings", icon: Settings },
      { title: "Docs & Video Tutorials", url: "/admin/help", icon: Video },
    ],
  },
];

export const navByRole: Record<Role, NavGroup[]> = {
  influencer: influencerNav,
  "store-admin": storeAdminNav,
  admin: adminNav,
};
