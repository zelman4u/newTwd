import React from 'react';
import {
  MapPin,
  Phone,
  Mail,
  Clock,
  Droplets,
  Users,
  Building2,
  ShieldCheck,
  Target,
  Eye,
  Award,
  CheckCircle2,
} from 'lucide-react';

interface DistrictProfileSectionProps {
  id?: string;
  isDarkTheme?: boolean;
  compact?: boolean;
}

const SERVICE_BARANGAYS = [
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
];

const CORE_VALUES = [
  {
    pillar: 'Pillar 01',
    letter: 'T',
    word: 'Transparency',
    accent: 'text-sky-400 border-sky-500/30 bg-sky-500/10',
    summary:
      'Open billing records, clear LWUA tariff schedules, and accountable public utility operations for every Tagoloan household.',
  },
  {
    pillar: 'Pillar 02',
    letter: 'W',
    word: 'Water Stewardship',
    accent: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
    summary:
      'Responsible protection of watersheds, pump stations, and distribution networks to guarantee safe, potable water supply.',
  },
  {
    pillar: 'Pillar 03',
    letter: 'D',
    word: 'Dedication',
    accent: 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10',
    summary:
      'Prompt pipeline maintenance, courteous customer service, and dependable daily operations serving all barangays.',
  },
];

const DIVISIONS = [
  {
    name: 'Administrative & General Services',
    role: 'Human resources, records management, procurement, and public assistance.',
  },
  {
    name: 'Commercial & Billing Operations',
    role: 'Meter reading, official billing statements, collections, and consumer accounts.',
  },
  {
    name: 'Engineering & Water Operations',
    role: 'Water production, pump stations, pipeline repairs, and new meter installations.',
  },
  {
    name: 'Finance & Treasury Division',
    role: 'Budgeting, accounting, official receipt auditing, and fiscal compliance.',
  },
];

export const DistrictProfileSection: React.FC<DistrictProfileSectionProps> = ({
  id = 'district-profile-card',
  compact = false,
}) => {
  return (
    <div id={id} className="space-y-10">
      {/* Institutional Mandate Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/15 border border-blue-500/30 text-xs font-bold text-sky-300">
              <Building2 className="h-3.5 w-3.5" />
              <span>Government-Owned &amp; Controlled Utility · P.D. 198</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Tagoloan Water District Institutional Profile
            </h2>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Established pursuant to Presidential Decree No. 198 (Provincial Water Utilities Act),
              Tagoloan Water District is mandated to operate, maintain, and expand reliable potable
              water supply systems throughout the Municipality of Tagoloan, Misamis Oriental.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              {SERVICE_BARANGAYS.map((brgy) => (
                <span
                  key={brgy}
                  className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs font-semibold text-slate-300"
                >
                  Brgy. {brgy}
                </span>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 flex items-start gap-3">
              <MapPin className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Main Office
                </p>
                <p className="text-xs text-slate-200 mt-0.5">
                  National Highway, Poblacion, Tagoloan, Misamis Oriental 9001
                </p>
              </div>
            </div>
            <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 flex items-start gap-3">
              <Phone className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Customer Hotline
                </p>
                <p className="text-xs text-slate-200 font-mono tabular-nums mt-0.5">
                  (088) 890-1234 · 0917-890-1234
                </p>
              </div>
            </div>
            <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 flex items-start gap-3">
              <Mail className="h-4 w-4 text-indigo-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Official Email
                </p>
                <p className="text-xs text-slate-200 mt-0.5">support@tagoloanwater.gov.ph</p>
              </div>
            </div>
            <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 flex items-start gap-3">
              <Clock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Office Hours
                </p>
                <p className="text-xs text-slate-200 mt-0.5">
                  Monday – Friday, 8:00 AM – 5:00 PM
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Vision & Mission Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="bg-slate-900 border border-blue-500/30 rounded-3xl p-6 sm:p-7 space-y-3 shadow-lg">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-blue-600/20 border border-blue-500/30 text-sky-400">
              <Eye className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                Institutional Vision
              </p>
              <h3 className="text-base font-bold text-white">
                Safe, Continuous Water for Every Generation
              </h3>
            </div>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            A progressive, financially viable, and environmentally responsible water district
            providing continuous, safe, and affordable potable water to every household and
            enterprise in Tagoloan.
          </p>
        </div>

        <div className="bg-slate-900 border border-emerald-500/30 rounded-3xl p-6 sm:p-7 space-y-3 shadow-lg">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-emerald-600/20 border border-emerald-500/30 text-emerald-400">
              <Target className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                Institutional Mission
              </p>
              <h3 className="text-base font-bold text-white">
                Accountable Utility Service &amp; Care
              </h3>
            </div>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            To develop, manage, and protect water resources and distribution systems through
            accurate metering, fair LWUA tariff administration, and responsive public service.
          </p>
        </div>
      </div>

      {/* T-W-D Core Values */}
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Award className="h-5 w-5 text-sky-400" />
          <h3 className="text-lg font-extrabold text-white">T-W-D Core Values</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {CORE_VALUES.map((item) => (
            <div
              key={item.letter}
              className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-3 shadow-md"
            >
              <div className="flex items-center justify-between">
                <div
                  className={`h-11 w-11 rounded-2xl border flex items-center justify-center text-xl font-black font-mono ${item.accent}`}
                >
                  {item.letter}
                </div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {item.pillar}
                </span>
              </div>
              <h4 className="text-base font-bold text-white">{item.word}</h4>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">{item.summary}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Organizational Structure */}
      {!compact && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 shadow-xl">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-sky-400" />
            <div>
              <h3 className="text-lg font-extrabold text-white">Organizational Structure</h3>
              <p className="text-xs text-slate-400">
                Governance &amp; Functional Divisions of Tagoloan Water District
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="bg-slate-950/80 border border-blue-500/30 rounded-2xl p-5 flex items-start gap-3.5">
              <div className="p-2.5 rounded-xl bg-blue-600/20 text-sky-400 shrink-0">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                  Policy-Making Body
                </p>
                <p className="text-sm font-bold text-white mt-0.5">Board of Directors</p>
                <p className="text-xs text-slate-400 mt-1">
                  Oversees district policy, tariff approvals, and long-term infrastructure plans.
                </p>
              </div>
            </div>

            <div className="bg-slate-950/80 border border-emerald-500/30 rounded-2xl p-5 flex items-start gap-3.5">
              <div className="p-2.5 rounded-xl bg-emerald-600/20 text-emerald-400 shrink-0">
                <Droplets className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Executive Management
                </p>
                <p className="text-sm font-bold text-white mt-0.5">
                  Office of the General Manager
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Leads daily district operations, engineering programs, and service reliability.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-800">
            {DIVISIONS.map((div) => (
              <div
                key={div.name}
                className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 space-y-1.5"
              >
                <div className="flex items-center gap-1.5 text-sky-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <h4 className="text-xs font-bold text-white">{div.name}</h4>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{div.role}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default DistrictProfileSection;
