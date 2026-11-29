import React from 'react';
import { resolveSchoolLogo } from '../../assets/branding';
import { KopLineStyle, SchoolSettings } from '../../types/siakad';
import { inferInstitutionIdFromSchool, resolveFoundationName } from '../../utils/pdfKopSuratUtils';

export interface PkbmKopSuratHeaderProps {
  schoolSettings: SchoolSettings;
  kopLineStyle?: KopLineStyle;
  className?: string;
}

const KopDividerLine: React.FC<{ style: KopLineStyle }> = ({ style }) => {
  if (style === 'none') {
    return null;
  }

  if (style === 'modern_accent') {
    return (
      <div className="mt-2.5">
        <div className="h-[3.5px] bg-[#065F46] rounded-full" />
        <div className="h-[1.5px] bg-[#B45309] mt-[2.5px] rounded-full" />
      </div>
    );
  }

  if (style === 'single_bold') {
    return (
      <div className="mt-2.5">
        <div className="h-[3.5px] bg-black" />
      </div>
    );
  }

  if (style === 'double_slim') {
    return (
      <div className="mt-2.5">
        <div className="h-[1.5px] bg-black" />
        <div className="h-[1.5px] bg-black mt-[3px]" />
      </div>
    );
  }

  // Default baru ('classic_double'): Garis Kop Resmi 3-Lapis (tipis - tebal - tipis) bergaya surat dinas rapi
  return (
    <div className="mt-2.5">
      <div className="h-[1px] bg-black" />
      <div className="h-[3.5px] bg-black mt-[2px]" />
      <div className="h-[1px] bg-black mt-[2px]" />
    </div>
  );
};

/**
 * Komponen Header Kop Surat Resmi PKBM yang konsisten untuk seluruh lembar pratinjau
 * dan cetak dokumen A4 (Rapor, Surat Keterangan, Daftar Rombel, Surat Tugas, Presensi,
 * Perangkat Ajar, dan Naskah Ujian).
 */
export const PkbmKopSuratHeader: React.FC<PkbmKopSuratHeaderProps> = ({
  schoolSettings,
  kopLineStyle = 'classic_double',
  className = '',
}) => {
  const institutionId = inferInstitutionIdFromSchool(schoolSettings);
  const foundationName = resolveFoundationName(schoolSettings);

  if (schoolSettings.letterheadUrl) {
    return (
      <div className={`mb-5 ${className}`}>
        <img
          src={schoolSettings.letterheadUrl}
          alt={`Kop Surat ${schoolSettings.schoolName}`}
          referrerPolicy="no-referrer"
          className="w-full max-h-36 object-contain mx-auto"
        />
        <KopDividerLine style={kopLineStyle} />
      </div>
    );
  }

  return (
    <div className={`mb-6 ${className}`}>
      <header className="pb-1 flex items-center gap-4">
        <div className="w-[76px] h-[76px] shrink-0 flex items-center justify-center">
          <img
            src={resolveSchoolLogo(schoolSettings.logoUrl, institutionId)}
            alt={`Logo ${schoolSettings.schoolName}`}
            referrerPolicy="no-referrer"
            className="w-[74px] h-[74px] object-contain"
          />
        </div>
        <div className="flex-1 text-center text-black">
          <p className="!text-[12pt] !leading-tight font-bold uppercase tracking-wide">
            {foundationName}
          </p>
          <h2 className="!text-[15pt] !leading-tight font-bold uppercase tracking-tight mt-0.5">
            {schoolSettings.schoolName}
          </h2>
          <p className="!text-[10.5pt] !leading-tight font-bold uppercase mt-0.5">
            PROGRAM PENDIDIKAN KESETARAAN PAKET A (SD), PAKET B (SMP), DAN PAKET C (SMA)
          </p>
          <p className="!text-[10pt] !leading-snug mt-1">
            {schoolSettings.address}
          </p>
          <p className="!text-[10pt] !leading-snug">
            NPSN: {schoolSettings.npsn}
            {schoolSettings.phone ? ` · Telp: ${schoolSettings.phone}` : ''}
            {schoolSettings.email ? ` · Email: ${schoolSettings.email}` : ''}
            {schoolSettings.website ? ` · ${schoolSettings.website}` : ''}
          </p>
        </div>
      </header>
      <KopDividerLine style={kopLineStyle} />
    </div>
  );
};

