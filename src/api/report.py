"""
Hospital-Grade Clinical Handoff & Fall-Monitoring Report Generator (A4 HTML & PDF).

Follows official French hospital nursing standards (HAS):
  - Transmissions ciblées C.D.A.R. (Cible, Données, Actions, Résultats)
  - Synthèse SAED (Situation, Antécédents, Évaluation, Demande)
  - Official Hendrich II Fall Risk Model (0-16 points, High Risk >= 5)
  - HAS Post-Fall Clinical Checklist (vitals, red flags, EIGS declaration)
  - GDPR / Edge Privacy Attestation (0 pixels, 0 bytes audio retained, 0 Cloud)
"""

from __future__ import annotations

import html
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional


def _esc(val: Any) -> str:
    return html.escape(str(val if val is not None else "—"))


def _format_room(bed_id: str, en: bool) -> str:
    digits = "".join(ch for ch in (bed_id or "") if ch.isdigit())
    if digits:
        return f"{'Room' if en else 'Chambre'} {int(digits)}"
    return bed_id or ("Room" if en else "Chambre")


def _policy_label(policy: str, en: bool) -> str:
    mapping = {
        "strict_bed_rest": ("Strict bed rest (alert on sit-up)", "Alitement strict (alerte dès le redressement)"),
        "bed_edge": ("Bed-edge pre-alert", "Pré-alerte au bord du lit"),
        "standing_only": ("Supervised standing only", "Lever surveillé (alerte si debout seul)"),
        "fall_only": ("Autonomous (fall detection only)", "Autonome (détection chute uniquement)"),
    }
    pair = mapping.get(policy, mapping["bed_edge"])
    return pair[0] if en else pair[1]


def _event_to_cdar(evt: Dict[str, Any], en: bool) -> Dict[str, str]:
    """Translate a Section 6C edge alert event into official C.D.A.R. nursing fields."""
    ev_name = evt.get("event", "")
    lvl = evt.get("alert_level", "PRE_ALERT_ORANGE")
    vid = evt.get("voice_id_triggered", "")
    conf_pct = int(round(float(evt.get("confidence", 0.0)) * 100))
    vt = evt.get("voice_triage") or None
    ack = bool(evt.get("acknowledged", False))
    pager = evt.get("pager_enabled", True)

    lvl_map = {
        "CRITICAL_RED": ("CRITICAL", "CRITIQUE"),
        "PRE_ALERT_ORANGE": ("PRE-ALERT", "PRÉ-ALERTE"),
        "MAINTENANCE": ("MAINTENANCE", "MAINTENANCE"),
    }
    lvl_lbl = lvl_map.get(lvl, ("INFO", "INFO"))[0 if en else 1]

    cible_map = {
        "fall_confirmed": ("Confirmed Fall" if not (vt and not vt.get("conscious")) else "Unresponsive Fall (Critical)",
                           "Chute confirmée" if not (vt and not vt.get("conscious")) else "Chute sans réponse (Urgence vitale)"),
        "sit_up_strict_alert": ("Restricted sit-up (Strict bed rest)", "Redressement interdit (Alitement strict)"),
        "fast_sit_up_alert": ("Rapid sit-up (Orthostatic risk)", "Redressement brusque (Risque vertige)"),
        "pre_exit_alert": ("Nocturnal bed-exit attempt", "Tentative de lever nocturne"),
        "bed_exit_unassisted": ("Unassisted bed exit", "Lever sans assistance"),
        "distress_agitation_alert": ("Prolonged nocturnal agitation", "Agitation nocturne inhabituelle"),
        "sensor_maintenance_alert": ("Sensor impact / tilt alert", "Choc ou inclinaison du boîtier"),
    }
    cible = cible_map.get(ev_name, ("Clinical alert", "Alerte clinique"))[0 if en else 1]

    # D — Données (Observations & sensor evidence)
    if vt is not None:
        if not vt.get("conscious"):
            donnees = (
                f"60 GHz radar fall detection (conf. {conf_pct}%). Local 15s voice triage: NO vocal response."
                if en
                else f"Détection radar 60 GHz (conf. {conf_pct} %). Triage vocal local 15 s : AUCUNE réponse vocale."
            )
        elif vt.get("pain_reported"):
            donnees = (
                f"60 GHz radar fall detection (conf. {conf_pct}%). Patient conscious — pain reported: {vt['pain_reported']}."
                if en
                else f"Détection radar 60 GHz (conf. {conf_pct} %). Patient conscient — douleur signalée : {vt['pain_reported']}."
            )
        else:
            donnees = (
                f"60 GHz radar fall detection (conf. {conf_pct}%). Patient conscious, no pain reported."
                if en
                else f"Détection radar 60 GHz (conf. {conf_pct} %). Patient conscient, aucune douleur signalée."
            )
    elif ev_name == "sensor_maintenance_alert":
        donnees = evt.get("details") or ("Accelerometer tilt >= 5° detected." if en else "Inclinaison accéléromètre >= 5° détectée.")
    else:
        donnees = (
            f"60 GHz radar detection (conf. {conf_pct}%). {evt.get('details', '')}"
            if en
            else f"Détection radar 60 GHz (conf. {conf_pct} %). {evt.get('details', '')}"
        )

    # A — Actions (Device + Nurse Pager)
    if vid == "VISUAL_ONLY_DEAF":
        actions = (
            "Audio muted (deaf profile); high-contrast bedside screen + visual flash"
            if en
            else "Audio coupé (profil surdité) ; message haute visibilité sur écran boîtier + flash visuel"
        )
    elif ev_name == "fall_confirmed":
        actions = (
            "Red floor LED, calm check-in prompt, 15s local mic triage (0 B retained)"
            if en
            else "LED rouge d'urgence, question vocale rassurante, micro local 15 s puis purge (0 O conservé)"
        )
    elif ev_name == "sensor_maintenance_alert":
        actions = (
            "Automatic fail-safe maintenance notification sent to nursing station"
            if en
            else "Notification automatique de maintenance transmise au poste infirmier"
        )
    else:
        actions = (
            f"Amber floor guidance LED + offline bedside vocal brake ({vid})"
            if en
            else f"Éclairage ambre au sol + diffusion du frein vocal hors-ligne ({vid})"
        )
    if pager and ev_name != "sensor_maintenance_alert":
        actions += " + DECT nurse pager triggered." if en else " + appel Bipeur infirmier DECT."
    else:
        actions += "."

    # R — Résultats
    if ack:
        resultats = "Acknowledged by nursing staff · Managed." if en else "Alerte acquittée par l'équipe · Prise en charge."
    elif lvl == "CRITICAL_RED":
        resultats = "URGENT — Immediate bedside evaluation required." if en else "URGENT — Évaluation soignante immédiate requise."
    else:
        resultats = "Pending nurse acknowledgement." if en else "En attente d'acquittement au poste."

    return {
        "level": lvl,
        "level_label": lvl_lbl,
        "cible": cible,
        "donnees": donnees,
        "actions": actions,
        "resultats": resultats,
    }


def render_clinical_report_html(
    patient: Dict[str, Any],
    profile: Dict[str, Any],
    events: List[Dict[str, Any]],
    device_id: str,
    ambient_lux: float,
    lang: str = "fr",
    autoprint: bool = False,
) -> str:
    """Render an authentic, A4 print/PDF-ready French/English hospital clinical handoff report."""
    en = (lang or "fr").lower() == "en"
    now = datetime.now()
    date_str = now.strftime("%Y-%m-%d %H:%M") if en else now.strftime("%d/%m/%Y à %H:%M")
    doc_ref = f"DPI-VEIL-{now.strftime('%Y%m%d-%H%M')}-{patient.get('patient_ref', 'P000')}"
    room = _format_room(patient.get("bed_id", ""), en)
    sector = patient.get("sector") or ("General Ward" if en else "Secteur Général")

    h2 = patient.get("hendrich2") or {}
    h2_score = int(h2.get("score", patient.get("risk_score", 0)))
    h2_max = int(h2.get("max_score", 16))
    h2_high = h2_score >= 5
    h2_items = h2.get("items") or {}
    h2_pts = h2.get("points") or {}
    flags = profile.get("flags") or patient.get("flags") or {}

    h2_status = (
        ("HIGH RISK (≥ 5)" if en else "HAUT RISQUE (≥ 5)")
        if h2_high
        else (("MODERATE RISK" if en else "RISQUE MODÉRÉ") if h2_score >= 2 else ("LOW RISK" if en else "FAIBLE RISQUE"))
    )
    h2_badge_cls = "badge-crit" if h2_high else ("badge-warn" if h2_score >= 2 else "badge-ok")

    h2_rows = [
        ("Confusion / disorientation / impulsivity" if en else "Confusion, désorientation, impulsivité", "+4", bool(h2_items.get("confusion_disorientation")), h2_pts.get("confusion_disorientation", 0)),
        ("Symptomatic depression" if en else "Dépression symptomatique", "+2", bool(h2_items.get("symptomatic_depression")), h2_pts.get("symptomatic_depression", 0)),
        ("Altered elimination" if en else "Troubles de l'élimination / diurétiques", "+1", bool(h2_items.get("altered_elimination")), h2_pts.get("altered_elimination", 0)),
        ("Dizziness / vertigo" if en else "Vertiges / hypotension orthostatique", "+1", bool(h2_items.get("dizziness_vertigo")), h2_pts.get("dizziness_vertigo", 0)),
        ("Male gender" if en else "Sexe masculin", "+1", bool(h2_items.get("male_gender")), h2_pts.get("male_gender", 0)),
        ("Any administered antiepileptics" if en else "Antiépileptiques administrés", "+2", bool(h2_items.get("antiepileptics")), h2_pts.get("antiepileptics", 0)),
        ("Any administered benzodiazepines" if en else "Benzodiazépines / apparentés", "+1", bool(h2_items.get("benzodiazepines")), h2_pts.get("benzodiazepines", 0)),
        ("Get-Up-and-Go test (mobility)" if en else "Test Get-Up-and-Go (mobilité au lever)", "0/1/3/4", int(h2_items.get("get_up_and_go", 0)) > 0, h2_pts.get("get_up_and_go", 0)),
    ]

    h2_table_rows = ""
    for i in range(0, len(h2_rows), 2):
        left = h2_rows[i]
        right = h2_rows[i + 1] if i + 1 < len(h2_rows) else None
        l_box = "&#9745;" if left[2] else "&#9744;"
        r_html = ""
        if right:
            r_box = "&#9745;" if right[2] else "&#9744;"
            r_html = f"""
              <td class="chk">{r_box}</td>
              <td>{_esc(right[0])} <span class="muted">({right[1]})</span></td>
              <td class="num right">{right[3]}</td>
            """
        h2_table_rows += f"""
          <tr>
            <td class="chk">{l_box}</td>
            <td>{_esc(left[0])} <span class="muted">({left[1]})</span></td>
            <td class="num right sep-col">{left[3]}</td>
            {r_html}
          </tr>
        """

    # Build C.D.A.R. rows
    has_fall = any(e.get("event") == "fall_confirmed" for e in events)
    if events:
        cdar_rows_html = ""
        for idx, ev in enumerate(events, 1):
            row = _event_to_cdar(ev, en)
            bcls = "badge-crit" if row["level"] == "CRITICAL_RED" else ("badge-maint" if row["level"] == "MAINTENANCE" else "badge-warn")
            cdar_rows_html += f"""
              <tr>
                <td class="num center">#{idx}<br><span class="badge {bcls}">{_esc(row['level_label'])}</span></td>
                <td><strong>{_esc(row['cible'])}</strong></td>
                <td>{_esc(row['donnees'])}</td>
                <td>{_esc(row['actions'])}</td>
                <td>{_esc(row['resultats'])}</td>
              </tr>
            """
    else:
        cdar_rows_html = f"""
          <tr>
            <td class="num center">—<br><span class="badge badge-ok">{'CALM' if en else 'CALME'}</span></td>
            <td><strong>{'Nocturnal monitoring' if en else 'Veille nocturne calme'}</strong></td>
            <td>{'No bed-exit attempt or fall detected (' + str(round(ambient_lux, 1)) + ' lux).' if en else 'Aucune tentative de lever à risque ni chute détectée (' + str(round(ambient_lux, 1)) + ' lux).'}</td>
            <td>{'Continuous lens-free 60 GHz radar standby (0 false alarms).' if en else 'Veille radar 60 GHz continue sans caméra (0 fausse alarme).'}</td>
            <td>{'Patient calm in bed · Continue standard protocol.' if en else 'Patient calme au lit · Poursuivre la surveillance habituelle.'}</td>
          </tr>
        """

    policy_txt = _policy_label(str(flags.get("exit_policy", "bed_edge")), en)
    dwell_txt = f"{flags.get('alert_dwell_sec', 1.0)} s"
    sched_txt = ("24/7 (Day & Night)" if en else "24h/24 (Jour & Nuit)") if flags.get("monitor_day_and_night") else ("Night (< 10 lux)" if en else "Nuit (< 10 lux)")
    pager_txt = ("Active" if en else "Actif") if flags.get("pager_enabled", True) else ("Silent" if en else "Silencieux")
    deaf_txt = ("Audio muted · Visual screen only" if en else "Audio coupé · Écran haute visibilité seul") if flags.get("hearing_impaired") else ("Human voice + bedside screen" if en else "Voix humaine hors-ligne + écran boîtier")

    pdf_url = f"/api/report/pdf?lang={'en' if en else 'fr'}"
    autoprint_js = "<script>window.addEventListener('load', () => setTimeout(() => window.print(), 250));</script>" if autoprint else ""

    return f"""<!doctype html>
<html lang="{'en' if en else 'fr'}">
<head>
  <meta charset="utf-8" />
  <title>{'Clinical Handoff Report' if en else 'Rapport Clinique de Relève'} — {_esc(room)} ({_esc(patient.get('patient_ref'))})</title>
  <style>
    @page {{ size: A4 portrait; margin: 11mm 12mm; }}
    * {{ box-sizing: border-box; margin: 0; padding: 0; }}
    body {{
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #16202A;
      background: #E9ECEF;
      font-size: 10.5pt;
      line-height: 1.38;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }}
    .toolbar {{
      position: sticky;
      top: 0;
      z-index: 10;
      background: #1C242B;
      color: #F4F2EC;
      padding: 10px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      border-bottom: 1px solid #334155;
    }}
    .toolbar-title {{ font-size: 13px; font-weight: 700; }}
    .toolbar-btns {{ display: flex; gap: 8px; }}
    .tbtn {{
      appearance: none;
      text-decoration: none;
      border: 1px solid rgba(255,255,255,0.22);
      background: rgba(255,255,255,0.10);
      color: #FFFFFF;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 700;
      padding: 7px 14px;
      border-radius: 6px;
      cursor: pointer;
    }}
    .tbtn.primary {{ background: #2D6A5B; border-color: #2D6A5B; }}
    .tbtn:hover {{ filter: brightness(1.08); }}

    .sheet {{
      width: 210mm;
      min-height: 297mm;
      margin: 16px auto 28px;
      background: #FFFFFF;
      padding: 12mm 13mm;
      box-shadow: 0 6px 24px rgba(15, 23, 42, 0.14);
      display: flex;
      flex-direction: column;
      gap: 11px;
    }}
    @media print {{
      body {{ background: #FFFFFF; }}
      .no-print {{ display: none !important; }}
      .sheet {{ width: auto; min-height: auto; margin: 0; padding: 0; box-shadow: none; }}
    }}

    .doc-header {{
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      border-bottom: 2px solid #1C242B;
      padding-bottom: 8px;
    }}
    .doc-brand {{ font-size: 8.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #2D6A5B; }}
    .doc-header h1 {{ font-size: 14.5pt; font-weight: 800; color: #1C242B; margin-top: 2px; letter-spacing: -0.02em; }}
    .doc-sub {{ font-size: 8.5pt; color: #475569; margin-top: 2px; }}
    .doc-meta {{
      text-align: right;
      font-size: 8.5pt;
      color: #334155;
      background: #F8FAFC;
      border: 1px solid #CBD5E1;
      border-radius: 4px;
      padding: 6px 9px;
      min-width: 195px;
    }}
    .doc-meta div {{ margin-bottom: 2px; }}
    .doc-meta strong {{ color: #0F172A; }}

    .sec-title {{
      font-size: 9.5pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1C242B;
      background: #F1F5F9;
      border-left: 3.5px solid #2D6A5B;
      padding: 4px 8px;
      margin-bottom: 6px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }}
    .sec-title.alert-sec {{ border-left-color: #B91C1C; background: #FEF2F2; color: #7F1D1D; }}

    .id-grid {{
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      margin-bottom: 6px;
    }}
    .id-cell {{
      border: 1px solid #CBD5E1;
      border-radius: 4px;
      padding: 5px 8px;
      background: #FAFBFD;
    }}
    .id-cell span {{ display: block; font-size: 7.5pt; text-transform: uppercase; color: #64748B; font-weight: 700; }}
    .id-cell strong {{ display: block; font-size: 10pt; color: #0F172A; margin-top: 1px; }}

    .clin-grid {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 5px 12px;
      border: 1px solid #CBD5E1;
      border-radius: 4px;
      padding: 7px 10px;
      font-size: 8.8pt;
    }}
    .clin-grid span {{ display: block; font-size: 7.3pt; text-transform: uppercase; color: #64748B; font-weight: 700; }}
    .clin-grid p {{ color: #1E293B; margin-top: 1px; }}

    table {{ width: 100%; border-collapse: collapse; font-size: 8.6pt; }}
    th, td {{ border: 1px solid #CBD5E1; padding: 4.5px 7px; vertical-align: top; }}
    th {{ background: #F8FAFC; text-align: left; font-size: 8pt; text-transform: uppercase; color: #334155; font-weight: 700; }}
    .chk {{ width: 22px; text-align: center; font-size: 10.5pt; color: #1C242B; }}
    .num {{ font-variant-numeric: tabular-nums; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }}
    .right {{ text-align: right; width: 32px; font-weight: 700; }}
    .center {{ text-align: center; width: 84px; }}
    .sep-col {{ border-right: 2px solid #94A3B8; }}
    .muted {{ color: #64748B; font-size: 7.8pt; }}

    .badge {{
      display: inline-block;
      padding: 2px 7px;
      border-radius: 3px;
      font-size: 7.3pt;
      font-weight: 800;
      letter-spacing: 0.03em;
      white-space: nowrap;
      flex-shrink: 0;
    }}
    .badge-ok {{ background: #DCFCE7; color: #166534; border: 1px solid #86EFAC; }}
    .badge-warn {{ background: #FEF3C7; color: #92400E; border: 1px solid #FCD34D; }}
    .badge-crit {{ background: #FEE2E2; color: #991B1B; border: 1px solid #FCA5A5; }}
    .badge-maint {{ background: #EDE9FE; color: #5B21B6; border: 1px solid #C4B5FD; }}

    .cfg-strip {{
      margin-top: 6px;
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
      font-size: 8.2pt;
      background: #F8FAFC;
      border: 1px solid #CBD5E1;
      border-radius: 4px;
      padding: 6px 9px;
    }}
    .cfg-strip span {{ display: block; font-size: 7pt; text-transform: uppercase; color: #64748B; font-weight: 700; }}
    .cfg-strip strong {{ color: #0F172A; }}

    .postfall-box {{
      border: 1px solid #CBD5E1;
      border-radius: 4px;
      padding: 8px 10px;
      font-size: 8.6pt;
      display: flex;
      flex-direction: column;
      gap: 7px;
    }}
    .vitals-line {{
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding-bottom: 6px;
      border-bottom: 1px dashed #CBD5E1;
      font-weight: 600;
    }}
    .checks-grid {{
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 5px 8px;
      font-size: 8.3pt;
    }}

    .rgpd-banner {{
      border: 1px solid #99C2B5;
      background: #F2F9F6;
      color: #1B4332;
      border-radius: 4px;
      padding: 6px 10px;
      font-size: 8pt;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }}
    .rgpd-banner .num {{ white-space: nowrap; flex-shrink: 0; }}
    .sig-grid {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-top: auto;
      padding-top: 4px;
    }}
    .sig-box {{
      border: 1px solid #CBD5E1;
      border-radius: 4px;
      padding: 6px 9px;
      min-height: 52px;
      font-size: 7.8pt;
      color: #475569;
    }}
    .sig-box strong {{ display: block; color: #0F172A; font-size: 8.2pt; margin-bottom: 18px; }}
  </style>
  {autoprint_js}
</head>
<body>
  <div class="toolbar no-print">
    <div class="toolbar-title">{'Clinical Handoff Report (A4 · HAS / C.D.A.R. / Hendrich II)' if en else 'Rapport Clinique de Relève (A4 · HAS / C.D.A.R. / Hendrich II)'} — {_esc(room)}</div>
    <div class="toolbar-btns">
      <a class="tbtn primary" href="{pdf_url}">{'Download PDF' if en else 'Télécharger PDF'}</a>
      <button class="tbtn" type="button" onclick="window.print()">{'Print' if en else 'Imprimer'}</button>
      <button class="tbtn" type="button" onclick="window.close()">{'Close' if en else 'Fermer'}</button>
    </div>
  </div>

  <article class="sheet">
    <header class="doc-header">
      <div>
        <div class="doc-brand">{'NURSING CARE RECORD · VEILLANCE EDGE' if en else 'DOSSIER DE SOINS INFIRMIERS · VEILLANCE EDGE'}</div>
        <h1>{'Clinical Handoff & Fall-Monitoring Sheet' if en else 'Fiche de Relève Infirmière & Suivi de Chute'}</h1>
        <div class="doc-sub">{'Targeted Nursing Transmissions (C.D.A.R. · HAS Guidelines) · Hendrich II Fall Risk Model' if en else 'Transmissions ciblées (méthode C.D.A.R. · Recommandations HAS) · Modèle Hendrich II'}</div>
      </div>
      <div class="doc-meta">
        <div><strong>{'Ref:' if en else 'Réf. :'}</strong> <span class="num">{_esc(doc_ref)}</span></div>
        <div><strong>{'Issued:' if en else 'Édité le :'}</strong> <span class="num">{_esc(date_str)}</span></div>
        <div><strong>{'Ward:' if en else 'Service :'}</strong> {_esc(sector)}</div>
        <div><strong>{'Edge Unit:' if en else 'Boîtier :'}</strong> <span class="num">{_esc(device_id)}</span></div>
      </div>
    </header>

    <section>
      <div class="sec-title">
        <span>{'1. Pseudonymized Identification & Clinical Context (SAED)' if en else '1. Identification pseudonymisée & Contexte clinique (SAED)'}</span>
        <span class="muted">{'Zero PII stored on bedside unit' if en else 'Zéro nom stocké sur le boîtier (RGPD)'}</span>
      </div>
      <div class="id-grid">
        <div class="id-cell"><span>{'Room / Bed' if en else 'Chambre / Lit'}</span><strong>{_esc(room)} ({_esc(patient.get('bed_id'))})</strong></div>
        <div class="id-cell"><span>{'EHR Patient Ref' if en else 'Réf. Patient (DPI)'}</span><strong class="num">{_esc(patient.get('patient_ref'))}</strong></div>
        <div class="id-cell"><span>{'Age / Weight' if en else 'Âge / Poids'}</span><strong class="num">{_esc(patient.get('age'))} {'y/o' if en else 'ans'} · {_esc(patient.get('weight_kg', '—'))} kg</strong></div>
        <div class="id-cell"><span>{'Length of Stay' if en else 'Durée de séjour'}</span><strong class="num">{_esc(patient.get('stay_days'))} {'days' if en else 'jours'}</strong></div>
      </div>
      <div class="clin-grid">
        <div><span>{'Admission Reason' if en else "Motif d'hospitalisation"}</span><p>{_esc(patient.get('reason'))}</p></div>
        <div><span>{'Active Treatments' if en else 'Traitements actifs'}</span><p>{_esc(patient.get('treatments'))}</p></div>
        <div><span>{'Mobility' if en else 'Mobilité'}</span><p>{_esc(patient.get('mobility'))}</p></div>
        <div><span>{'Medical Antecedents' if en else 'Antécédents'}</span><p>{_esc(patient.get('antecedents'))}</p></div>
        <div><span>{'Fall History' if en else 'Historique de chutes'}</span><p>{_esc(patient.get('medical_history'))}</p></div>
        <div><span>{'Caregiver Note' if en else 'Note soignant'}</span><p>{_esc(patient.get('caregiver_note'))}</p></div>
      </div>
    </section>

    <section>
      <div class="sec-title">
        <span>{'2. Fall Risk Assessment — Hendrich II Model (0–16 · High Risk ≥ 5)' if en else '2. Évaluation du Risque de Chute — Modèle Hendrich II (0–16 · Haut risque ≥ 5)'}</span>
        <span class="badge {h2_badge_cls} num">HENDRICH II : {h2_score} / {h2_max} · {h2_status}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th class="chk"></th>
            <th>{'Hendrich II Criterion' if en else 'Critère Hendrich II'}</th>
            <th class="right sep-col">Pts</th>
            <th class="chk"></th>
            <th>{'Hendrich II Criterion' if en else 'Critère Hendrich II'}</th>
            <th class="right">Pts</th>
          </tr>
        </thead>
        <tbody>{h2_table_rows}</tbody>
      </table>
      <div class="cfg-strip">
        <div><span>{'Active Radar Policy' if en else 'Politique radar active'}</span><strong>{_esc(policy_txt)}</strong></div>
        <div><span>{'Delay / Window' if en else 'Délai / Plage'}</span><strong>{_esc(dwell_txt)} · {_esc(sched_txt)}</strong></div>
        <div><span>{'Bedside Response' if en else 'Réponse boîtier'}</span><strong>{_esc(deaf_txt)}</strong></div>
        <div><span>{'DECT Nurse Pager' if en else 'Bipeur DECT'}</span><strong>{_esc(pager_txt)}</strong></div>
      </div>
    </section>

    <section>
      <div class="sec-title {'alert-sec' if has_fall else ''}">
        <span>{'3. Targeted Nursing Transmissions — C.D.A.R. Log' if en else '3. Transmissions Ciblées — Méthode C.D.A.R. (Journal de veille)'}</span>
        <span class="num">{len(events)} {'event(s)' if en else 'événement(s)'}</span>
      </div>
      <table>
        <thead>
          <tr>
            <th class="center">{'Level' if en else 'Niveau'}</th>
            <th style="width:18%;">{'Target (C)' if en else 'Cible (C)'}</th>
            <th style="width:27%;">{'Data (D)' if en else 'Données (D)'}</th>
            <th style="width:26%;">{'Actions (A)' if en else 'Actions (A)'}</th>
            <th style="width:17%;">{'Results (R)' if en else 'Résultats (R)'}</th>
          </tr>
        </thead>
        <tbody>{cdar_rows_html}</tbody>
      </table>
    </section>

    <section>
      <div class="sec-title">
        <span>{'4. Post-Fall Clinical Check & Prevention Plan (HAS — To complete by RN)' if en else '4. Évaluation Post-Chute & Plan de Prévention (HAS — À compléter par IDE)'}</span>
        <span class="muted">{'Mandatory if fall confirmed' if en else 'Obligatoire en cas de chute confirmée'}</span>
      </div>
      <div class="postfall-box">
        <div class="vitals-line">
          <span>{'BP:' if en else 'TA :'} ______ / ______ mmHg</span>
          <span>{'HR:' if en else 'FC :'} ______ bpm</span>
          <span>SpO₂ : ______ %</span>
          <span>Glasgow : ____ / 15</span>
          <span>{'Pain (EVA):' if en else 'Douleur EVA :'} ____ / 10</span>
        </div>
        <div class="checks-grid">
          <div>&#9744; {'Head trauma / LOC' if en else 'Trauma crânien / PC'}</div>
          <div>&#9744; {'Suspected fracture' if en else 'Suspicion fracture'}</div>
          <div>&#9744; {'Wound / hematoma' if en else 'Plaie / hématome'}</div>
          <div>&#9744; {'Physician notified' if en else 'Médecin prévenu'}</div>
          <div>&#9744; {'Assisted lift done' if en else 'Relevage assisté'}</div>
          <div>&#9744; {'Family informed' if en else 'Entourage informé'}</div>
          <div>&#9744; {'24–48h monitoring' if en else 'Surveillance 24–48h'}</div>
          <div>{'EIGS report:' if en else 'Déclaration EIGS :'} &#9744; {'Yes' if en else 'Oui'} &#9744; {'No' if en else 'Non'}</div>
        </div>
      </div>
    </section>

    <div class="rgpd-banner">
      <span><strong>{'Edge Sovereignty & GDPR:' if en else 'Conformité RGPD & Souveraineté Edge :'}</strong> {'TI IWR6843 60 GHz radar · TinyML v3 (90.7% LSO acc.) · 0 camera pixels · 0 bytes audio retained · 0 Cloud transfer (RAM-only OverlayFS).' if en else 'Radar TI IWR6843 60 GHz · TinyML v3 (90,7 % LSO) · 0 caméra / 0 pixel · 0 octet audio conservé · 0 transfert Cloud (OverlayFS RAM).'}</span>
      <span class="num"><strong>audio_retained: 0 B</strong></span>
    </div>

    <footer class="sig-grid">
      <div class="sig-box"><strong>{'Outgoing RN (Night Shift)' if en else 'IDE Équipe sortante (Relève)'}</strong>{'Name / Time / Signature:' if en else 'Nom / Heure / Visa :'}</div>
      <div class="sig-box"><strong>{'Incoming RN (Day Shift)' if en else 'IDE Équipe entrante'}</strong>{'Name / Time / Signature:' if en else 'Nom / Heure / Visa :'}</div>
      <div class="sig-box"><strong>{'Attending Physician (if fall)' if en else 'Médecin référent (si chute)'}</strong>{'Name / Date / Signature:' if en else 'Nom / Date / Visa :'}</div>
    </footer>
  </article>
</body>
</html>
"""


def render_html_to_pdf_bytes(html_content: str) -> Optional[bytes]:
    """
    Convert A4 clinical HTML into real PDF bytes 100% offline using local Chromium/Chrome
    if installed on the host. Returns None if no headless browser binary is found.
    """
    chrome_bin = (
        shutil.which("google-chrome")
        or shutil.which("chromium")
        or shutil.which("chromium-browser")
    )
    if not chrome_bin:
        return None

    with tempfile.TemporaryDirectory(prefix="veillance_pdf_") as tmpdir:
        tmp = Path(tmpdir)
        html_path = tmp / "report.html"
        pdf_path = tmp / "report.pdf"
        html_path.write_text(html_content, encoding="utf-8")

        cmd = [
            chrome_bin,
            "--headless=new",
            "--disable-gpu",
            "--no-sandbox",
            "--no-pdf-header-footer",
            f"--print-to-pdf={pdf_path}",
            html_path.as_uri(),
        ]
        try:
            proc = subprocess.run(cmd, capture_output=True, timeout=20, check=False)
            if proc.returncode == 0 and pdf_path.exists() and pdf_path.stat().st_size > 1000:
                return pdf_path.read_bytes()
        except Exception:
            return None
    return None
