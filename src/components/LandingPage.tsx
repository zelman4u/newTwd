import React, { useState, useEffect } from 'react';
import {
  Droplet,
  Menu,
  X,
  Phone,
  Mail,
  MapPin,
  Clock,
  ChevronDown,
  ChevronRight,
  Calculator,
  CheckCircle2,
  AlertTriangle,
  Wrench,
  Megaphone,
  Calendar,
  Send,
  FileText,
  Gauge,
  MessageSquare,
  Headphones,
  LogIn,
  Building2,
  Home,
} from 'lucide-react';
import { Announcement } from '../types';
import { mockDb } from '../mockDb';
import { apiClient } from '../services/apiClient';
import { initRealtimeSocket } from '../services/realtimeSocket';
import {
  WaterTariffConfig,
  getActiveTariffConfig,
  calculateWaterTariff,
  calculateFranchiseTax,
} from '../utils/tariffCalculator';
import { compareAnnouncementsCanonical } from '../utils/canonicalSort';
import { sanitizeAnnouncements } from '../utils/announcementSanitizer';
import { DistrictProfileSection } from './common/DistrictProfileSection';
import { BaymaxChatWidget } from './common/BaymaxChatWidget';

const OFFICIAL_LOGO_URL = 'https://lh3.googleusercontent.com/d/1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg';
const FALLBACK_LOGO_URL = 'https://drive.google.com/thumbnail?id=1R8aOCfamLWF4BN_r3Nk02-6juOR6Zqjg&sz=w500';

interface LandingPageProps {
  announcements?: Announcement[];
  onNavigate?: (page: 'login' | 'register') => void;
  onNavigateToLogin?: () => void;
  onNavigateToRegister?: () => void;
}

const formatAdvisoryCategory = (category?: string): string => {
  switch (String(category || '').toLowerCase()) {
    case 'disruption':
    case 'emergency':
    case 'alert':
      return 'Service Interruption';
    case 'maintenance':
      return 'Preventive Maintenance';
    case 'event':
      return 'Community Event';
    default:
      return 'General Notice';
  }
};

const getAdvisoryBadgeStyle = (category?: string): string => {
  switch (String(category || '').toLowerCase()) {
    case 'disruption':
    case 'emergency':
    case 'alert':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/35';
    case 'maintenance':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
    case 'event':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
    default:
      return 'bg-sky-500/15 text-sky-300 border-sky-500/35';
  }
};

const FAQ_ITEMS = [
  {
    q: 'How is my monthly water bill calculated?',
    a: 'Accounts with zero consumption (0 m³) are charged ₱0.00 with no minimum baseline fee. Usage from 1 to 10 m³ is billed at the flat minimum charge for your classification (Residential or Commercial). Consumption above 10 m³ follows progressive cubic-meter rate brackets, plus the 2% government franchise tax.',
  },
  {
    q: 'How do I activate my online Consumer Portal account?',
    a: 'Click "Register Account" and complete the online registration form with your barangay and contact details. If you need a new water meter, you can schedule installation inside the portal; once installed and verified by the district office, your official Account Number and Meter ID are issued automatically.',
  },
  {
    q: 'Where and how can I pay my water bill?',
    a: 'You may settle bills over the counter at the Tagoloan Water District Main Office Cashier in Poblacion (Monday to Friday, 8:00 AM – 5:00 PM) or upload your payment receipt in the Consumer Portal for cashier verification.',
  },
  {
    q: 'What happens if my water bill becomes overdue?',
    a: 'A late payment surcharge applies after the due date. Accounts with two or more unpaid billing periods receive a formal Disconnection Notice with a grace period to settle before disconnection.',
  },
  {
    q: 'How do I report a pipeline leak or low water pressure?',
    a: 'Sign in to the Consumer Portal and submit a service ticket under Reports & Inquiries, or call our hotline at (088) 890-1234 / 0917-890-1234 for immediate technical dispatch.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  announcements: propAnnouncements,
  onNavigate,
  onNavigateToLogin,
  onNavigateToRegister,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [logoSrc, setLogoSrc] = useState(OFFICIAL_LOGO_URL);
  const [logoFailed, setLogoFailed] = useState(false);

  const goLogin = () => {
    setMobileMenuOpen(false);
    if (onNavigate) onNavigate('login');
    else if (onNavigateToLogin) onNavigateToLogin();
  };

  const goRegister = () => {
    setMobileMenuOpen(false);
    if (onNavigate) onNavigate('register');
    else if (onNavigateToRegister) onNavigateToRegister();
  };

  // Live tariff configuration synced with Admin Settings
  const [tariffConfig, setTariffConfig] = useState<WaterTariffConfig>(() => getActiveTariffConfig());

  // Live public advisories synced with App props, local store, API, and realtime bus
  const [announcements, setAnnouncements] = useState<Announcement[]>(() => {
    const seed =
      Array.isArray(propAnnouncements) && propAnnouncements.length > 0
        ? propAnnouncements
        : mockDb.getAnnouncements();
    return sanitizeAnnouncements(seed).sort(compareAnnouncementsCanonical);
  });

  useEffect(() => {
    if (Array.isArray(propAnnouncements) && propAnnouncements.length > 0) {
      setAnnouncements(sanitizeAnnouncements(propAnnouncements).sort(compareAnnouncementsCanonical));
    }
  }, [propAnnouncements]);

  // Interactive Bill Calculator state
  const [calcClass, setCalcClass] = useState<'Residential' | 'Commercial'>('Residential');
  const [calcUsage, setCalcUsage] = useState<number>(15);
  const safeUsage = Math.max(0, Number.isFinite(calcUsage) ? calcUsage : 0);
  const estBasicCharge = calculateWaterTariff(safeUsage, calcClass, tariffConfig);
  const estFranchiseTax = calculateFranchiseTax(estBasicCharge, tariffConfig);
  const estTotalAmount = Math.round((estBasicCharge + estFranchiseTax) * 100) / 100;

  // FAQ accordion state
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  // Contact form state
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactBarangay, setContactBarangay] = useState('Poblacion');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSubmitted, setContactSubmitted] = useState(false);

  useEffect(() => {
    let active = true;
    const refreshAnnouncements = async () => {
      try {
        const res = await apiClient.getAnnouncements({ skipLogging: true });
        const list = Array.isArray(res) ? res : Array.isArray((res as any)?.announcements) ? (res as any).announcements : [];
        if (active && list.length > 0) {
          const clean = sanitizeAnnouncements(list).sort(compareAnnouncementsCanonical);
          setAnnouncements(clean);
          mockDb.saveAnnouncements(clean);
        }
      } catch {
        // Keep existing store announcements
      }
    };
    refreshAnnouncements();

    const unsubscribe = initRealtimeSocket((msg) => {
      if (msg.type === 'TARIFF_UPDATED') {
        setTariffConfig(getActiveTariffConfig());
      }
      if (
        msg.type === 'ANNOUNCEMENT_PUBLISHED' ||
        msg.type === 'ANNOUNCEMENT_UPDATED' ||
        msg.type === 'ANNOUNCEMENT_DELETED'
      ) {
        setAnnouncements(
          sanitizeAnnouncements(mockDb.getAnnouncements()).sort(compareAnnouncementsCanonical)
        );
        refreshAnnouncements();
      }
    });

    const handleSync = () => {
      setTariffConfig(getActiveTariffConfig());
      setAnnouncements(
        sanitizeAnnouncements(mockDb.getAnnouncements()).sort(compareAnnouncementsCanonical)
      );
    };
    window.addEventListener('storage', handleSync);
    window.addEventListener('twd_tariff_updated', handleSync);
    window.addEventListener('twd_database_updated', handleSync);

    return () => {
      active = false;
      unsubscribe();
      window.removeEventListener('storage', handleSync);
      window.removeEventListener('twd_tariff_updated', handleSync);
      window.removeEventListener('twd_database_updated', handleSync);
    };
  }, []);

  const latestUrgentAdvisory = announcements.find(
    (a) => a.category === 'disruption' || a.category === 'maintenance'
  );

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !contactMessage.trim()) return;
    setContactSubmitted(true);
    setContactName('');
    setContactEmail('');
    setContactPhone('');
    setContactMessage('');
  };

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-slate-950 text-slate-100 flex flex-col selection:bg-blue-600 selection:text-white">
      {/* Top Municipal Contact Bar */}
      <div className="bg-slate-900 border-b border-slate-800/80 text-xs text-slate-300 hidden md:block">
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-4">
          <div className="flex items-center gap-5 min-w-0">
            <span className="inline-flex items-center gap-1.5 truncate">
              <MapPin className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span>Poblacion, Tagoloan, Misamis Oriental</span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums shrink-0">
              <Phone className="h-3.5 w-3.5 text-sky-400" />
              <span>(088) 890-1234 · 0917-890-1234</span>
            </span>
            <span className="hidden xl:inline-flex items-center gap-1.5 shrink-0">
              <Mail className="h-3.5 w-3.5 text-sky-400" />
              <span>support@tagoloanwater.gov.ph</span>
            </span>
          </div>
          <div className="inline-flex items-center gap-1.5 text-slate-400 shrink-0">
            <Clock className="h-3.5 w-3.5 text-emerald-400" />
            <span>Mon – Fri, 8:00 AM – 5:00 PM</span>
          </div>
        </div>
      </div>

      {/* Live Advisory Strip (Only shown if a live service interruption or maintenance notice is active) */}
      {latestUrgentAdvisory && (
        <div className="bg-gradient-to-r from-blue-950 via-slate-900 to-blue-950 border-b border-blue-800/40">
          <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold uppercase tracking-wider text-[10px] border shrink-0 ${getAdvisoryBadgeStyle(
                  latestUrgentAdvisory.category
                )}`}
              >
                {latestUrgentAdvisory.category === 'disruption' ? (
                  <AlertTriangle className="h-3 w-3" />
                ) : (
                  <Wrench className="h-3 w-3" />
                )}
                <span>{formatAdvisoryCategory(latestUrgentAdvisory.category)}</span>
              </span>
              <span className="text-slate-100 font-medium truncate">
                {latestUrgentAdvisory.title}
              </span>
            </div>
            <button
              type="button"
              onClick={() => scrollToSection('advisories')}
              className="text-sky-400 hover:text-sky-300 font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span>View Details</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Sticky Navigation Header */}
      <header className="sticky top-0 z-40 bg-slate-950/90 backdrop-blur-lg border-b border-slate-800 shadow-lg shadow-slate-950/50">
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-18 flex items-center justify-between gap-2 sm:gap-4">
          {/* Brand Crest & Name */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 sm:gap-3 text-left cursor-pointer min-w-0 group"
          >
            <div className="h-10 w-10 sm:h-11 sm:w-11 rounded-xl bg-slate-900 border border-blue-500/40 shadow-md flex items-center justify-center overflow-hidden p-0.5 shrink-0">
              {!logoFailed ? (
                <img
                  src={logoSrc}
                  alt="Tagoloan Water District"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover rounded-lg"
                  onError={() => {
                    if (logoSrc !== FALLBACK_LOGO_URL) setLogoSrc(FALLBACK_LOGO_URL);
                    else setLogoFailed(true);
                  }}
                />
              ) : (
                <Droplet className="h-6 w-6 text-sky-400" />
              )}
            </div>
            <div className="min-w-0">
              <span className="block text-sm sm:text-base font-extrabold text-white tracking-tight leading-tight truncate">
                Tagoloan Water District
              </span>
              <span className="hidden sm:block text-[11px] font-medium text-sky-400 leading-tight truncate">
                Official Municipal Water Utility Portal
              </span>
            </div>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1 text-xs font-semibold text-slate-300">
            {[
              { id: 'services', label: 'Services' },
              { id: 'district-profile', label: 'District Profile' },
              { id: 'rates', label: 'Water Rates' },
              { id: 'advisories', label: 'Advisories' },
              { id: 'contact', label: 'Contact' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className="px-3 py-2 rounded-lg hover:text-white hover:bg-slate-900 transition cursor-pointer whitespace-nowrap"
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Single Primary Header CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={goLogin}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow-md shadow-blue-950/50 transition cursor-pointer whitespace-nowrap"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Sign In</span>
              <span className="hidden sm:inline">to Portal</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800 transition cursor-pointer"
              aria-label="Toggle Menu"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-800 bg-slate-950 px-4 sm:px-6 py-4 space-y-1.5">
            {[
              { id: 'services', label: 'Online Services' },
              { id: 'district-profile', label: 'District Profile & Mandate' },
              { id: 'rates', label: 'Official Water Rates & Calculator' },
              { id: 'advisories', label: 'Public Advisories' },
              { id: 'contact', label: 'Contact & Main Office' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className="block w-full text-left px-3.5 py-2.5 rounded-xl text-sm font-semibold text-slate-200 hover:text-white hover:bg-slate-900 transition cursor-pointer"
              >
                {item.label}
              </button>
            ))}
            <div className="pt-3 mt-2 border-t border-slate-800 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={goRegister}
                className="px-4 py-2.5 bg-slate-900 border border-slate-700 text-slate-100 rounded-xl text-xs font-bold cursor-pointer"
              >
                Register Account
              </button>
              <button
                type="button"
                onClick={goLogin}
                className="px-4 py-2.5 bg-blue-600 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Portal Sign In
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* HERO SECTION */}
        <section className="relative overflow-hidden py-10 sm:py-12 lg:py-14 bg-gradient-to-b from-slate-950 via-slate-900/60 to-slate-950">
          <div
            className="pointer-events-none absolute -top-24 right-1/4 h-96 w-96 rounded-full bg-blue-600/15 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute bottom-0 left-10 h-72 w-72 rounded-full bg-sky-500/10 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Hero Left Column */}
              <div className="lg:col-span-7 space-y-6">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-950/70 border border-blue-500/30 text-xs font-bold text-sky-300">
                  <Droplet className="h-3.5 w-3.5 text-sky-400" />
                  <span>Tagoloan Water District · Misamis Oriental</span>
                </div>

                <h1 className="text-3xl sm:text-5xl lg:text-[3.25rem] font-black text-white tracking-tight leading-[1.1] text-balance">
                  Clean, Reliable Water Service for{' '}
                  <span className="text-transparent bg-clip-text bg-gradient-to-r from-sky-400 via-blue-400 to-cyan-300">
                    Tagoloan
                  </span>
                </h1>

                <p className="text-sm sm:text-lg text-slate-300 leading-relaxed max-w-xl">
                  Access your monthly water meter readings, inspect itemized billing statements and
                  official receipts, schedule new meter installations, and receive real-time
                  district advisories online.
                </p>

                {/* District Key Metrics */}
                <div className="grid grid-cols-3 gap-2.5 sm:gap-4 pt-5 border-t border-slate-800/80 max-w-lg">
                  <div>
                    <p className="text-xl sm:text-2xl font-black text-white font-mono tabular-nums">8,500+</p>
                    <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">Connected Households</p>
                  </div>
                  <div>
                    <p className="text-xl sm:text-2xl font-black text-sky-400 font-mono tabular-nums">100%</p>
                    <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">Potable Water Standard</p>
                  </div>
                  <div>
                    <p className="text-xl sm:text-2xl font-black text-emerald-400 font-mono tabular-nums">24/7</p>
                    <p className="text-[11px] sm:text-xs text-slate-400 mt-0.5">Online Portal Access</p>
                  </div>
                </div>
              </div>

              {/* Hero Right Column: Portal Showcase Preview Card */}
              <div className="lg:col-span-5">
                <div className="relative">
                  <div
                    className="pointer-events-none absolute -inset-3 rounded-3xl bg-gradient-to-tr from-blue-600/25 via-sky-500/15 to-cyan-400/20 blur-2xl"
                    aria-hidden="true"
                  />
                  <div className="relative bg-slate-900 border border-slate-700/80 rounded-3xl p-5 sm:p-7 shadow-2xl space-y-5">
                    <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-800">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="h-10 w-10 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-sky-400 shrink-0">
                          <Gauge className="h-5 w-5" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-white truncate">Consumer Service Portal</p>
                          <p className="text-xs text-slate-400 truncate">Real-Time Billing &amp; Meter Ledger</p>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-bold text-emerald-300 shrink-0">
                        <span className="h-2 w-2 rounded-full bg-emerald-400" />
                        <span>Online</span>
                      </span>
                    </div>

                    {/* Live Tariff Highlights Inside Card */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4">
                        <p className="text-[11px] font-semibold text-slate-400">
                          Residential Min. (1–10 m³)
                        </p>
                        <p className="text-2xl font-black text-white font-mono tabular-nums mt-1">
                          ₱{tariffConfig.residential.baseMinCharge.toFixed(2)}
                        </p>
                        <p className="text-[11px] text-emerald-400 mt-1">0 m³ = ₱0.00 Charge</p>
                      </div>

                      <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4">
                        <p className="text-[11px] font-semibold text-slate-400">
                          Commercial Min. (1–10 m³)
                        </p>
                        <p className="text-2xl font-black text-sky-400 font-mono tabular-nums mt-1">
                          ₱{tariffConfig.commercial.baseMinCharge.toFixed(2)}
                        </p>
                        <p className="text-[11px] text-slate-400 mt-1">
                          +{(tariffConfig.franchiseTaxRate * 100).toFixed(0)}% Franchise Tax
                        </p>
                      </div>
                    </div>

                    {/* Feature Checklist */}
                    <div className="space-y-2.5 text-xs text-slate-200 pt-1">
                      {[
                        'Itemized monthly water bill breakdown & official receipts',
                        'Verified odometer readings with previous & present dial history',
                        'Direct water meter installation scheduling & status tracker',
                        'Instant district maintenance notices & customer support tickets',
                      ].map((feat) => (
                        <div key={feat} className="flex items-start gap-2.5">
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* DIGITAL SERVICES SECTION */}
        <section id="services" className="py-10 lg:py-12 border-t border-slate-800/80 bg-slate-950">
          <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="text-center max-w-2xl mx-auto space-y-2.5">
              <span className="inline-block text-xs font-bold uppercase tracking-widest text-sky-400">
                Digital Utility Services
              </span>
              <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                Everything You Need in One Portal
              </h2>
              <p className="text-sm sm:text-base text-slate-400">
                Designed for Tagoloan residents and commercial establishments to monitor water
                usage, verify statements, and request district assistance effortlessly.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {[
                {
                  icon: FileText,
                  color: 'text-sky-400 bg-sky-500/15 border-sky-500/30',
                  title: 'Transparent Billing',
                  desc: 'Inspect every bill with cubic-meter tier computations, franchise tax, payment history, and printable official receipts.',
                },
                {
                  icon: Gauge,
                  color: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
                  title: 'Meter Reading History',
                  desc: 'Review verified previous and present meter dial readings chronologically across every billing month.',
                },
                {
                  icon: Wrench,
                  color: 'text-amber-400 bg-amber-500/15 border-amber-500/30',
                  title: 'Meter Installation',
                  desc: 'Apply for a new water meter connection, pick a preferred installation schedule, and track technician updates.',
                },
                {
                  icon: MessageSquare,
                  color: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
                  title: 'Customer Assistance',
                  desc: 'Report pipeline leaks, request reconnection or extensions, and receive direct replies from TWD staff.',
                },
              ].map((svc) => {
                const Icon = svc.icon;
                return (
                  <div
                    key={svc.title}
                    className="bg-slate-900 border border-slate-800 hover:border-blue-500/40 rounded-2xl p-6 space-y-4 transition shadow-md"
                  >
                    <div
                      className={`h-11 w-11 rounded-xl border flex items-center justify-center ${svc.color}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="space-y-1.5">
                      <h3 className="text-base font-bold text-white">{svc.title}</h3>
                      <p className="text-xs text-slate-400 leading-relaxed">{svc.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* INSTITUTIONAL DISTRICT PROFILE SECTION */}
        <section
          id="district-profile"
          className="py-10 lg:py-12 border-t border-slate-800/80 bg-slate-900/30"
        >
          <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8">
            <DistrictProfileSection id="landing-district-profile" isDarkTheme={true} />
          </div>
        </section>

        {/* OFFICIAL WATER RATES & INTERACTIVE BILL CALCULATOR */}
        <section id="rates" className="py-10 lg:py-12 border-t border-slate-800/80 bg-slate-950">
          <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <span className="inline-block text-xs font-bold uppercase tracking-widest text-sky-400">
                  Official Tariff Matrix
                </span>
                <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                  Water Rates &amp; Interactive Bill Calculator
                </h2>
                <p className="text-sm text-slate-400">
                  All rates below reflect the active Tagoloan Water District tariff schedule. Zero
                  consumption (0 m³) incurs ₱0.00 charge.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                <span className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300">
                  Franchise Tax: <strong className="text-white">{(tariffConfig.franchiseTaxRate * 100).toFixed(0)}%</strong>
                </span>
                <span className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-800 text-slate-300">
                  Late Surcharge: <strong className="text-amber-300">{(tariffConfig.latePaymentSurchargeRate * 100).toFixed(0)}%</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Rate Matrix Table (7 cols) */}
              <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-3xl overflow-hidden shadow-xl">
                <div className="px-6 py-4 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-white">
                    Standard ½″ Meter Cubic Rate Brackets
                  </h3>
                  <span className="text-[11px] font-semibold text-sky-400">Live Synced Rates</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-950/40 border-b border-slate-800 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="py-3.5 px-3 sm:px-6">Consumption Bracket</th>
                        <th className="py-3.5 px-3 sm:px-4 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <Home className="h-3.5 w-3.5 text-emerald-400" />
                            <span>Residential</span>
                          </span>
                        </th>
                        <th className="py-3.5 px-3 sm:px-6 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5">
                            <Building2 className="h-3.5 w-3.5 text-sky-400" />
                            <span>Commercial</span>
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 font-mono tabular-nums">
                      <tr className="bg-slate-950/40">
                        <td className="py-3.5 px-3 sm:px-6 font-sans text-slate-300 font-medium">
                          0 m³ <span className="text-[11px] sm:text-xs text-slate-500">(No consumption)</span>
                        </td>
                        <td className="py-3.5 px-3 sm:px-4 text-right font-bold text-slate-300">₱0.00</td>
                        <td className="py-3.5 px-3 sm:px-6 text-right font-bold text-slate-300">₱0.00</td>
                      </tr>
                      <tr className="bg-blue-950/25">
                        <td className="py-3.5 px-3 sm:px-6 font-sans font-bold text-white">
                          1 – 10 m³ <span className="text-[11px] sm:text-xs text-sky-300 font-medium">(Minimum flat)</span>
                        </td>
                        <td className="py-3.5 px-3 sm:px-4 text-right font-bold text-emerald-400">
                          ₱{tariffConfig.residential.baseMinCharge.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-3 sm:px-6 text-right font-bold text-sky-400">
                          ₱{tariffConfig.commercial.baseMinCharge.toFixed(2)}
                        </td>
                      </tr>
                      <tr className="hover:bg-slate-800/40 transition">
                        <td className="py-3.5 px-3 sm:px-6 font-sans text-slate-300">11 – 20 m³ (per m³)</td>
                        <td className="py-3.5 px-3 sm:px-4 text-right text-slate-200">
                          ₱{tariffConfig.residential.tier1_rate.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-3 sm:px-6 text-right text-slate-200">
                          ₱{tariffConfig.commercial.tier1_rate.toFixed(2)}
                        </td>
                      </tr>
                      <tr className="hover:bg-slate-800/40 transition">
                        <td className="py-3.5 px-3 sm:px-6 font-sans text-slate-300">21 – 30 m³ (per m³)</td>
                        <td className="py-3.5 px-3 sm:px-4 text-right text-slate-200">
                          ₱{tariffConfig.residential.tier2_rate.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-3 sm:px-6 text-right text-slate-200">
                          ₱{tariffConfig.commercial.tier2_rate.toFixed(2)}
                        </td>
                      </tr>
                      <tr className="hover:bg-slate-800/40 transition">
                        <td className="py-3.5 px-3 sm:px-6 font-sans text-slate-300">31 – 40 m³ (per m³)</td>
                        <td className="py-3.5 px-3 sm:px-4 text-right text-slate-200">
                          ₱{tariffConfig.residential.tier3_rate.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-3 sm:px-6 text-right text-slate-200">
                          ₱{tariffConfig.commercial.tier3_rate.toFixed(2)}
                        </td>
                      </tr>
                      <tr className="hover:bg-slate-800/40 transition">
                        <td className="py-3.5 px-3 sm:px-6 font-sans text-slate-300">41 – 50 m³ (per m³)</td>
                        <td className="py-3.5 px-3 sm:px-4 text-right text-slate-200">
                          ₱{tariffConfig.residential.tier4_rate.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-3 sm:px-6 text-right text-slate-200">
                          ₱{tariffConfig.commercial.tier4_rate.toFixed(2)}
                        </td>
                      </tr>
                      <tr className="hover:bg-slate-800/40 transition">
                        <td className="py-3.5 px-3 sm:px-6 font-sans text-slate-300">51+ m³ (per m³)</td>
                        <td className="py-3.5 px-3 sm:px-4 text-right text-slate-200">
                          ₱{tariffConfig.residential.tier5_rate.toFixed(2)}
                        </td>
                        <td className="py-3.5 px-3 sm:px-6 text-right text-slate-200">
                          ₱{tariffConfig.commercial.tier5_rate.toFixed(2)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Interactive Water Bill Calculator (5 cols) */}
              <div
                id="calculator"
                className="lg:col-span-5 bg-slate-900 border border-blue-500/30 rounded-3xl p-6 sm:p-7 shadow-xl space-y-5"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-blue-600/20 border border-blue-500/30 text-sky-400">
                    <Calculator className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">Water Bill Estimator</h3>
                    <p className="text-xs text-slate-400">
                      Slide or enter your monthly cubic meters (m³)
                    </p>
                  </div>
                </div>

                {/* Account Classification Toggle */}
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-950 border border-slate-800 rounded-xl">
                  {(['Residential', 'Commercial'] as const).map((cls) => (
                    <button
                      key={cls}
                      type="button"
                      onClick={() => setCalcClass(cls)}
                      className={`py-2.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        calcClass === cls
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {cls}
                    </button>
                  ))}
                </div>

                {/* Usage Slider + Input */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <label
                      htmlFor="landing-usage-input"
                      className="text-xs font-bold text-slate-300"
                    >
                      Monthly Consumption
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="landing-usage-input"
                        type="number"
                        min={0}
                        max={500}
                        value={calcUsage}
                        onChange={(e) => setCalcUsage(Math.max(0, Number(e.target.value) || 0))}
                        className="w-24 bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3 py-1.5 text-right text-sm font-mono tabular-nums font-bold text-white outline-none"
                      />
                      <span className="text-xs font-bold text-slate-400">m³</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={Math.min(80, safeUsage)}
                    onChange={(e) => setCalcUsage(Number(e.target.value))}
                    className="w-full accent-sky-400 cursor-pointer"
                    aria-label="Consumption slider in cubic meters"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-slate-500">
                    <span>0 m³</span>
                    <span>10 m³</span>
                    <span>30 m³</span>
                    <span>50 m³</span>
                    <span>80+ m³</span>
                  </div>
                </div>

                {/* Computation Breakdown */}
                <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between text-slate-300">
                    <span>Basic Water Charge</span>
                    <span className="font-mono tabular-nums font-semibold">
                      ₱{estBasicCharge.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-400">
                    <span>
                      Franchise Tax ({(tariffConfig.franchiseTaxRate * 100).toFixed(0)}%)
                    </span>
                    <span className="font-mono tabular-nums font-semibold">
                      ₱{estFranchiseTax.toFixed(2)}
                    </span>
                  </div>
                  <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                    <span className="font-bold text-white">Estimated Bill Total</span>
                    <span className="text-2xl font-black text-sky-400 font-mono tabular-nums">
                      ₱{estTotalAmount.toFixed(2)}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-400 leading-relaxed">
                  {safeUsage === 0
                    ? 'Zero consumption (0 m³): No minimum charge or tax applies.'
                    : safeUsage <= 10
                    ? `Billed at the ${calcClass} flat minimum charge for 1–10 m³.`
                    : `Includes the 1–10 m³ minimum charge plus ${safeUsage - 10} m³ across progressive tiers.`}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* PUBLIC ADVISORIES & ANNOUNCEMENTS */}
        <section
          id="advisories"
          className="py-10 lg:py-12 border-t border-slate-800/80 bg-slate-900/30"
        >
          <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="space-y-2 max-w-2xl">
              <span className="inline-block text-xs font-bold uppercase tracking-widest text-sky-400">
                Official Public Bulletin
              </span>
              <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                District Advisories &amp; Announcements
              </h2>
              <p className="text-sm text-slate-400">
                Real-time water service updates, preventive maintenance schedules, and board
                announcements.
              </p>
            </div>

            {announcements.length === 0 ? (
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-10 text-center space-y-2">
                <Megaphone className="h-8 w-8 text-slate-500 mx-auto" />
                <p className="text-base font-bold text-slate-200">
                  No active advisories at this time
                </p>
                <p className="text-xs text-slate-400">
                  Water supply operations are running normally across all Tagoloan service zones.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {announcements.slice(0, 6).map((ann, idx) => (
                  <article
                    key={ann.id || idx}
                    className="bg-slate-900 border border-slate-800 hover:border-blue-500/40 rounded-3xl p-6 flex flex-col justify-between gap-4 transition shadow-lg"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg font-bold text-[11px] border ${getAdvisoryBadgeStyle(
                            ann.category
                          )}`}
                        >
                          {formatAdvisoryCategory(ann.category)}
                        </span>
                        <span className="text-slate-400 font-mono tabular-nums inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5" />
                          {ann.date}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white leading-snug">{ann.title}</h3>
                      <p className="text-xs sm:text-sm text-slate-300 leading-relaxed line-clamp-4">
                        {ann.content}
                      </p>
                    </div>
                    <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                      <span>By {ann.postedBy || 'TWD Administration'}</span>
                      <span className="text-sky-400 font-semibold">Official Notice</span>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* FREQUENTLY ASKED QUESTIONS */}
        <section id="faq" className="py-10 lg:py-12 border-t border-slate-800/80 bg-slate-950">
          <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-4 space-y-2.5">
                <span className="inline-block text-xs font-bold uppercase tracking-widest text-sky-400">
                  Help Center
                </span>
                <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                  Frequently Asked Questions
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Quick answers about billing computations, account activation, payment options,
                  and reporting service concerns.
                </p>
              </div>

              <div className="lg:col-span-8 space-y-3">
                {FAQ_ITEMS.map((item, idx) => {
                  const isOpen = openFaqIdx === idx;
                  return (
                    <div
                      key={item.q}
                      className={`bg-slate-900 border rounded-2xl overflow-hidden transition ${
                        isOpen ? 'border-blue-500/50' : 'border-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                        className="w-full px-6 py-4 text-left flex items-center justify-between gap-4 cursor-pointer hover:bg-slate-800/50 transition"
                      >
                        <span className="text-sm font-bold text-white">{item.q}</span>
                        <ChevronDown
                          className={`h-4 w-4 text-sky-400 shrink-0 transition-transform ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-6 pb-5 text-sm text-slate-300 leading-relaxed border-t border-slate-800/70 pt-3.5">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* CONTACT & OFFICE LOCATION */}
        <section
          id="contact"
          className="py-10 lg:py-12 border-t border-slate-800/80 bg-slate-900/30"
        >
          <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-5 space-y-6">
                <div className="space-y-2">
                  <span className="inline-block text-xs font-bold uppercase tracking-widest text-sky-400">
                    Customer Assistance Desk
                  </span>
                  <h2 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
                    Get in Touch with TWD
                  </h2>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Visit our main office for walk-in cashiering and connection applications, or
                    send us an inquiry online.
                  </p>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4 text-sm">
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-blue-600/15 text-sky-400 shrink-0">
                      <MapPin className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-400">Main Office Address</p>
                      <p className="text-slate-200 mt-0.5">
                        National Highway, Poblacion, Tagoloan, Misamis Oriental 9001
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-emerald-600/15 text-emerald-400 shrink-0">
                      <Headphones className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-400">24/7 Leak &amp; Service Hotline</p>
                      <p className="text-slate-200 font-mono tabular-nums mt-0.5">
                        (088) 890-1234 · 0917-890-1234
                      </p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-indigo-600/15 text-indigo-400 shrink-0">
                      <Mail className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-400">Official Email</p>
                      <p className="text-slate-200 mt-0.5">support@tagoloanwater.gov.ph</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-amber-600/15 text-amber-400 shrink-0">
                      <Clock className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-400">Cashier &amp; Office Hours</p>
                      <p className="text-slate-200 mt-0.5">
                        Monday – Friday · 8:00 AM – 5:00 PM (No Noon Break)
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl">
                {contactSubmitted ? (
                  <div className="py-10 text-center space-y-3">
                    <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                      <CheckCircle2 className="h-7 w-7 text-emerald-400" />
                    </div>
                    <h3 className="text-lg font-bold text-white">Message Sent Successfully</h3>
                    <p className="text-sm text-slate-300 max-w-md mx-auto">
                      Thank you for reaching out to Tagoloan Water District. Our customer service
                      team will get back to you promptly.
                    </p>
                    <button
                      type="button"
                      onClick={() => setContactSubmitted(false)}
                      className="mt-2 px-5 py-2.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-bold rounded-xl transition cursor-pointer"
                    >
                      Send Another Inquiry
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleContactSubmit} className="space-y-4">
                    <div>
                      <h3 className="text-lg font-bold text-white">Public Inquiry Form</h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Have a question about billing, water rates, or new connections? Send us a
                        message below.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="contact-name"
                          className="block text-xs font-bold text-slate-300 mb-1.5"
                        >
                          Full Name
                        </label>
                        <input
                          id="contact-name"
                          type="text"
                          required
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          placeholder="Juan Dela Cruz"
                          className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="contact-phone"
                          className="block text-xs font-bold text-slate-300 mb-1.5"
                        >
                          Mobile Number
                        </label>
                        <input
                          id="contact-phone"
                          type="tel"
                          value={contactPhone}
                          onChange={(e) => setContactPhone(e.target.value)}
                          placeholder="0917 000 0000"
                          className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="contact-email"
                          className="block text-xs font-bold text-slate-300 mb-1.5"
                        >
                          Email Address (Optional)
                        </label>
                        <input
                          id="contact-email"
                          type="email"
                          value={contactEmail}
                          onChange={(e) => setContactEmail(e.target.value)}
                          placeholder="juan@email.com"
                          className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="contact-barangay"
                          className="block text-xs font-bold text-slate-300 mb-1.5"
                        >
                          Barangay
                        </label>
                        <select
                          id="contact-barangay"
                          value={contactBarangay}
                          onChange={(e) => setContactBarangay(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                        >
                          {[
                            'Baluarte',
                            'Casinglot',
                            'Gracia',
                            'Mohon',
                            'Natumolan',
                            'Poblacion',
                            'Rosario',
                            'Santa Ana',
                            'Santa Cruz',
                            'Sugbongcogon',
                          ].map((brgy) => (
                            <option key={brgy} value={brgy}>
                              Barangay {brgy}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="contact-message"
                        className="block text-xs font-bold text-slate-300 mb-1.5"
                      >
                        Message or Concern
                      </label>
                      <textarea
                        id="contact-message"
                        rows={4}
                        required
                        value={contactMessage}
                        onChange={(e) => setContactMessage(e.target.value)}
                        placeholder="Tell us how we can help..."
                        className="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                      />
                    </div>

                    <div className="flex items-center justify-end pt-2">
                      <button
                        type="submit"
                        className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl shadow-md transition inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Send className="h-4 w-4" />
                        <span>Send Inquiry</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="border-t border-slate-800 bg-slate-950">
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pb-8 border-b border-slate-800/80">
            <div className="md:col-span-5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-slate-900 border border-blue-500/40 overflow-hidden p-0.5 shrink-0">
                  {!logoFailed ? (
                    <img
                      src={logoSrc}
                      alt="Tagoloan Water District"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover rounded-lg"
                    />
                  ) : (
                    <Droplet className="h-5 w-5 text-sky-400 m-auto mt-2" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-extrabold text-white">Tagoloan Water District</p>
                  <p className="text-xs text-sky-400">Misamis Oriental · P.D. 198 Utility</p>
                </div>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed max-w-sm">
                Dedicated to delivering safe, continuous potable water and transparent online
                billing services to every household and business in Tagoloan.
              </p>
            </div>

            <div className="md:col-span-3 space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Quick Links
              </h4>
              <div className="flex flex-col space-y-2 text-xs text-slate-400">
                <button
                  type="button"
                  onClick={() => scrollToSection('services')}
                  className="text-left hover:text-white transition cursor-pointer"
                >
                  Digital Services
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('district-profile')}
                  className="text-left hover:text-white transition cursor-pointer"
                >
                  District Profile
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('rates')}
                  className="text-left hover:text-white transition cursor-pointer"
                >
                  Official Water Rates
                </button>
                <button
                  type="button"
                  onClick={() => scrollToSection('advisories')}
                  className="text-left hover:text-white transition cursor-pointer"
                >
                  Public Advisories
                </button>
              </div>
            </div>

            <div className="md:col-span-4 space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Online Portals
              </h4>
              <div className="flex flex-col space-y-2 text-xs">
                <button
                  type="button"
                  onClick={goLogin}
                  className="text-left text-sky-400 hover:text-sky-300 font-semibold transition cursor-pointer"
                >
                  Consumer &amp; Staff Portal Sign In →
                </button>
                <button
                  type="button"
                  onClick={goRegister}
                  className="text-left text-slate-300 hover:text-white transition cursor-pointer"
                >
                  Register New Consumer Account →
                </button>
                <p className="text-slate-500 pt-2">
                  Hotline: (088) 890-1234 · support@tagoloanwater.gov.ph
                </p>
              </div>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
            <p>© {new Date().getFullYear()} Tagoloan Water District. All rights reserved.</p>
            <p>Republic of the Philippines · Province of Misamis Oriental</p>
          </div>
        </div>
      </footer>

      {/* District Support Assistant */}
      <BaymaxChatWidget />
    </div>
  );
};

export default LandingPage;
