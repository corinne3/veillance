"""
30-Patient Hackathon Dataset Loader & Official Hendrich II Fall Risk Engine.

Parses `ressource/Hackathon_Chutes_30_patients.xlsx` using Python's stdlib
(zero external Excel dependencies, Raspberry Pi friendly), computes:
  1. Official Hendrich II Fall Risk Model (0-16 points, High Risk >= 5):
       - Confusion / disorientation / impulsivity (+4)
       - Symptomatic depression                   (+2)  [editable by nurse]
       - Altered elimination                      (+1)
       - Dizziness / vertigo                      (+1)
       - Male gender                              (+1)  [editable by nurse]
       - Any administered antiepileptics          (+2)
       - Any administered benzodiazepines         (+1)
       - Get-Up-and-Go test (0 / 1 / 3 / 4)       (+0..4)
  2. Section 6B pseudonymized clinical action flags (`flags`) used by the
     Tier 2 deterministic orchestrator to tailor bedside guidance (Deaf visual-only,
     Insulin distress check, Ortho slow-down, Sedative, Diuretic, Mobility aid).
"""

from __future__ import annotations

import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional

from src.common.config import PROJECT_ROOT, PatientProfile

DEFAULT_XLSX_PATH = PROJECT_ROOT / "ressource" / "Hackathon_Chutes_30_patients.xlsx"
DEFAULT_JSON_PATH = PROJECT_ROOT / "frontend" / "src" / "data" / "patients30.json"

HENDRICH2_MAX_SCORE = 16
HENDRICH2_HIGH_RISK_THRESHOLD = 5


def _norm(text: str) -> str:
    """Lowercase ASCII-folded string for robust French medical keyword matching."""
    nfkd = unicodedata.normalize("NFKD", text or "")
    return "".join(ch for ch in nfkd if not unicodedata.combining(ch)).lower().strip()


def _col_index(cell_ref: str) -> int:
    col = "".join(ch for ch in cell_ref if ch.isalpha())
    idx = 0
    for ch in col:
        idx = idx * 26 + (ord(ch.upper()) - ord("A") + 1)
    return idx - 1


def compute_hendrich2_from_items(items: Dict[str, Any]) -> Dict[str, Any]:
    """
    Compute exact Hendrich II score (0..16), high-risk classification (>= 5),
    and per-criterion point breakdown from the 8 official Hendrich II items.
    """
    gug = int(items.get("get_up_and_go", 0) or 0)
    if gug not in (0, 1, 3, 4):
        gug = 4 if gug >= 4 else (3 if gug >= 2 else (1 if gug == 1 else 0))

    clean_items: Dict[str, Any] = {
        "confusion_disorientation": bool(items.get("confusion_disorientation", False)),
        "symptomatic_depression": bool(items.get("symptomatic_depression", False)),
        "altered_elimination": bool(items.get("altered_elimination", False)),
        "dizziness_vertigo": bool(items.get("dizziness_vertigo", False)),
        "male_gender": bool(items.get("male_gender", False)),
        "antiepileptics": bool(items.get("antiepileptics", False)),
        "benzodiazepines": bool(items.get("benzodiazepines", False)),
        "get_up_and_go": gug,
    }

    points = {
        "confusion_disorientation": 4 if clean_items["confusion_disorientation"] else 0,
        "symptomatic_depression": 2 if clean_items["symptomatic_depression"] else 0,
        "altered_elimination": 1 if clean_items["altered_elimination"] else 0,
        "dizziness_vertigo": 1 if clean_items["dizziness_vertigo"] else 0,
        "male_gender": 1 if clean_items["male_gender"] else 0,
        "antiepileptics": 2 if clean_items["antiepileptics"] else 0,
        "benzodiazepines": 1 if clean_items["benzodiazepines"] else 0,
        "get_up_and_go": gug,
    }
    score = int(sum(points.values()))
    high_risk = score >= HENDRICH2_HIGH_RISK_THRESHOLD
    return {
        "model": "Hendrich II",
        "score": score,
        "max_score": HENDRICH2_MAX_SCORE,
        "threshold": HENDRICH2_HIGH_RISK_THRESHOLD,
        "high_risk": high_risk,
        "items": clean_items,
        "points": points,
    }


def derive_risk_level(hendrich2: Dict[str, Any], flags: Dict[str, Any], has_fall_history: bool = False) -> int:
    """
    Map official Hendrich II score + bedside clinical modifiers to Guardian risk level (1..3):
      - Level 3 (High risk): Hendrich II >= 5, OR score >= 4 with prior fall/ortho/hearing
      - Level 2 (Moderate):  Hendrich II 2..4, OR active bedside clinical flag (insulin, sedative, etc.)
      - Level 1 (Low):       Hendrich II 0..1 and no bedside clinical risk flags
    """
    sc = int(hendrich2["score"])
    if sc >= HENDRICH2_HIGH_RISK_THRESHOLD:
        return 3
    if sc >= 4 and (has_fall_history or flags.get("ortho_hypotension") or flags.get("hearing_impaired")):
        return 3
    if flags.get("hearing_impaired") or flags.get("cognitive_impairment"):
        return 3
    has_modifier = any(
        bool(flags.get(k))
        for k in (
            "ortho_hypotension",
            "sedative_active",
            "diuretic_active",
            "insulin_risk",
            "visual_impairment",
            "mobility_aid",
        )
    )
    if sc >= 2 or has_modifier or has_fall_history:
        return 2
    return 1


@dataclass
class PatientRecord:
    patient_ref: str
    bed_id: str
    age: int
    weight_kg: int
    sector: str
    stay_days: int
    antecedents: str
    lifestyle: str
    treatments: str
    caregiver_note: str
    medical_history: str
    reason: str
    mobility_raw: str
    simulated_situation: str
    risk_score: int  # Official Hendrich II score (0..16)
    risk_level: int  # Operational risk tier (1..3)
    flags: Dict[str, Any]
    hendrich2: Dict[str, Any]
    has_fall_history: bool = False
    risk_reasons: List[str] = field(default_factory=list)

    def to_ram_profile(self, lang: str = "fr", civility: Optional[str] = None) -> PatientProfile:
        """Return strictly pseudonymized Section 6B profile for device RAM (zero PII)."""
        return PatientProfile(
            bed_id=self.bed_id,
            patient_ref=self.patient_ref,
            risk_score=self.risk_score,
            risk_level=self.risk_level,
            night_window="22:00-06:00",
            lang=lang,
            civility=civility,
            flags=dict(self.flags),
        )

    def to_dashboard_dict(self) -> Dict[str, Any]:
        return {
            "patient_ref": self.patient_ref,
            "bed_id": self.bed_id,
            "age": self.age,
            "weight_kg": self.weight_kg,
            "sector": self.sector,
            "stay_days": self.stay_days,
            "antecedents": self.antecedents,
            "lifestyle": self.lifestyle,
            "treatments": self.treatments,
            "medical_history": self.medical_history,
            "reason": self.reason,
            "mobility": self.mobility_raw,
            "caregiver_note": self.caregiver_note,
            "simulated_situation": self.simulated_situation,
            "risk_score": self.risk_score,
            "risk_score_max": HENDRICH2_MAX_SCORE,
            "risk_level": self.risk_level,
            "hendrich2": self.hendrich2,
            "flags": self.flags,
            "risk_reasons": self.risk_reasons,
            "profile": self.to_ram_profile().to_dict(),
        }


def _extract_flags_and_score(row: Dict[str, str]) -> tuple[int, int, Dict[str, Any], Dict[str, Any], bool, List[str]]:
    ant = _norm(row.get("antecedents", ""))
    trt = _norm(row.get("treatments", ""))
    hist = _norm(row.get("medical_history", ""))
    motif = _norm(row.get("reason", ""))
    mob = _norm(row.get("mobility", ""))
    sit = _norm(row.get("simulated_situation", ""))
    note = _norm(row.get("caregiver_note", ""))
    combined = f"{ant} {trt} {hist} {motif} {note}"

    # 1. Official Hendrich II criteria extracted from dataset (6/8 auto-populated;
    #    male_gender & symptomatic_depression default False and are editable by nurse)
    confusion = any(k in combined for k in ("neurocognitif", "desorientation", "confusion", "memantine", "donepezil"))
    depression = any(
        k in combined
        for k in ("depress", "sertraline", "escitalopram", "venlafaxine", "mirtazapine", "fluoxetine", "citalopram")
    )
    elimination = (
        any(k in trt for k in ("furosemide", "indapamide"))
        or "incontinence urinaire" in ant
        or "infection urinaire" in motif
        or "nycturie" in combined
    )
    dizziness = any(k in combined for k in ("orthostatique", "vertiges", "vertige", "malaise"))
    antiepileptics = any(
        k in trt for k in ("pregabaline", "gabapentine", "levetiracetam", "valproate", "carbamazepine")
    ) or "epilep" in ant
    benzodiazepines = any(
        k in trt for k in ("lorazepam", "oxazepam", "alprazolam", "diazepam", "bromazepam", "zopiclone")
    )

    mobility_aid: Optional[str] = None
    get_up_and_go = 0
    if "aide humaine" in mob:
        mobility_aid = "aide_humaine"
        get_up_and_go = 4
    elif "deambulateur" in mob:
        mobility_aid = "deambulateur"
        get_up_and_go = 3
    elif "bequilles" in mob:
        mobility_aid = "bequilles"
        get_up_and_go = 3
    elif "canne" in mob:
        mobility_aid = "canne"
        get_up_and_go = 1

    hendrich2 = compute_hendrich2_from_items(
        {
            "confusion_disorientation": confusion,
            "symptomatic_depression": depression,
            "altered_elimination": elimination,
            "dizziness_vertigo": dizziness,
            "male_gender": False,  # Not provided in anonymized Excel; editable by nurse
            "antiepileptics": antiepileptics,
            "benzodiazepines": benzodiazepines,
            "get_up_and_go": get_up_and_go,
        }
    )

    # 2. Bedside Guardian clinical action flags (how the room box responds)
    hearing = "surdite" in combined
    visual = any(k in combined for k in ("glaucome", "latanoprost")) or "lunettes" in sit
    ortho = dizziness or "anemie" in combined
    sedative = benzodiazepines or any(k in trt for k in ("tramadol", "pregabaline"))
    insulin = "insuline" in combined or "hypoglycemie" in combined
    has_fall_history = (
        ("chute" in hist and "aucune chute" not in hist and "sans chute" not in hist)
        or "fracture" in hist
    )

    flags: Dict[str, Any] = {
        "cognitive_impairment": confusion,
        "hearing_impaired": hearing,
        "visual_impairment": visual,
        "ortho_hypotension": ortho,
        "sedative_active": sedative,
        "diuretic_active": elimination,
        "insulin_risk": insulin,
        "mobility_aid": mobility_aid,
    }

    risk_score = int(hendrich2["score"])
    risk_level = derive_risk_level(hendrich2, flags, has_fall_history=has_fall_history)

    has_any_clinical_flag = any(
        bool(flags.get(k))
        for k in (
            "cognitive_impairment",
            "hearing_impaired",
            "visual_impairment",
            "ortho_hypotension",
            "sedative_active",
            "diuretic_active",
            "insulin_risk",
            "mobility_aid",
        )
    )
    flags["exit_policy"] = "fall_only" if (risk_level <= 1 and not has_any_clinical_flag) else "bed_edge"
    flags["alert_dwell_sec"] = 1.0 if risk_level >= 3 else 1.8
    flags["monitor_day_and_night"] = False
    flags["pager_enabled"] = True

    # Transparent Hendrich II breakdown strings
    reasons: List[str] = []
    pts = hendrich2["points"]
    if pts["confusion_disorientation"]:
        reasons.append("Confusion / désorientation (+4)")
    if pts["symptomatic_depression"]:
        reasons.append("Dépression symptomatique (+2)")
    if pts["altered_elimination"]:
        reasons.append("Troubles d'élimination / diurétique (+1)")
    if pts["dizziness_vertigo"]:
        reasons.append("Vertiges / hypotension orthostatique (+1)")
    if pts["male_gender"]:
        reasons.append("Sexe masculin (+1)")
    if pts["antiepileptics"]:
        reasons.append("Antiépileptiques (+2)")
    if pts["benzodiazepines"]:
        reasons.append("Benzodiazépines / apparentés (+1)")
    if pts["get_up_and_go"]:
        reasons.append(f"Get-Up-and-Go / mobilité (+{pts['get_up_and_go']})")
    if not reasons:
        reasons.append("Hendrich II : 0/16 (faible risque)")

    return risk_score, risk_level, flags, hendrich2, has_fall_history, reasons


def load_patients_xlsx(path: Path = DEFAULT_XLSX_PATH) -> List[PatientRecord]:
    """Load and score all 30 patients from Hackathon_Chutes_30_patients.xlsx using Hendrich II.

    The original spreadsheet is not redistributed in the public repository: when it is
    absent, the same 30 fictitious profiles are read from the frontend JSON and re-scored.
    """
    if not path.exists():
        return load_patients_json()

    ns = {"a": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    with zipfile.ZipFile(path) as zf:
        sst: List[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            sr = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in sr.findall("a:si", ns):
                sst.append("".join(t.text or "" for t in si.findall(".//a:t", ns)))

        sh = ET.fromstring(zf.read("xl/worksheets/sheet1.xml"))
        xml_rows = sh.findall(".//a:row", ns)

    table: List[List[str]] = []
    for r in xml_rows:
        rmap: Dict[int, str] = {}
        for c in r.findall("a:c", ns):
            ci = _col_index(c.attrib["r"])
            t = c.attrib.get("t")
            v = c.find("a:v", ns)
            if v is None:
                rmap[ci] = ""
            elif t == "s":
                rmap[ci] = sst[int(v.text or "0")]
            else:
                rmap[ci] = v.text or ""
        if not rmap:
            continue
        max_c = max(rmap.keys())
        table.append([rmap.get(i, "").strip() for i in range(max_c + 1)])

    if len(table) < 2:
        return []

    patients: List[PatientRecord] = []
    for raw in table[1:]:
        if not raw or not raw[0]:
            continue
        padded = raw + [""] * max(0, 14 - len(raw))
        pid = padded[0]
        age = int(float(padded[1] or 0))
        weight = int(float(padded[2] or 0))
        antecedents = padded[3]
        lifestyle = padded[4]
        treatments = padded[5]
        caregiver_note = padded[6]
        bed_id = padded[7] or f"LIT-{pid[-2:]}"
        sector = padded[8] if padded[8] else "Secteur Général"
        stay_days = int(float(padded[9] or 0))
        medical_history = padded[10]
        reason = padded[11]
        mobility = padded[12]
        simulated = padded[13]

        row_dict = {
            "age": str(age),
            "antecedents": antecedents,
            "treatments": treatments,
            "caregiver_note": caregiver_note,
            "medical_history": medical_history,
            "reason": reason,
            "mobility": mobility,
            "simulated_situation": simulated,
        }
        score, risk_level, flags, hendrich2, has_fall_history, reasons = _extract_flags_and_score(row_dict)
        patients.append(
            PatientRecord(
                patient_ref=pid,
                bed_id=bed_id,
                age=age,
                weight_kg=weight,
                sector=sector,
                stay_days=stay_days,
                antecedents=antecedents,
                lifestyle=lifestyle,
                treatments=treatments,
                caregiver_note=caregiver_note,
                medical_history=medical_history,
                reason=reason,
                mobility_raw=mobility,
                simulated_situation=simulated,
                risk_score=score,
                risk_level=risk_level,
                flags=flags,
                hendrich2=hendrich2,
                has_fall_history=has_fall_history,
                risk_reasons=reasons,
            )
        )
    return patients


def load_patients_json(path: Path = DEFAULT_JSON_PATH) -> List[PatientRecord]:
    """Load the 30 fictitious patients from JSON and re-score them with Hendrich II."""
    import json

    if not path.exists():
        return []
    patients: List[PatientRecord] = []
    for p in json.loads(path.read_text(encoding="utf-8")):
        age = int(p.get("age") or 0)
        row_dict = {
            "age": str(age),
            "antecedents": p.get("antecedents", ""),
            "treatments": p.get("treatments", ""),
            "caregiver_note": p.get("caregiver_note", ""),
            "medical_history": p.get("medical_history", ""),
            "reason": p.get("reason", ""),
            "mobility": p.get("mobility", ""),
            "simulated_situation": p.get("simulated_situation", ""),
        }
        score, risk_level, flags, hendrich2, has_fall_history, reasons = _extract_flags_and_score(row_dict)
        patients.append(
            PatientRecord(
                patient_ref=p["patient_ref"],
                bed_id=p.get("bed_id") or f"LIT-{p['patient_ref'][-2:]}",
                age=age,
                weight_kg=int(p.get("weight_kg") or 0),
                sector=p.get("sector") or "Secteur Général",
                stay_days=int(p.get("stay_days") or 0),
                antecedents=row_dict["antecedents"],
                lifestyle=p.get("lifestyle", ""),
                treatments=row_dict["treatments"],
                caregiver_note=row_dict["caregiver_note"],
                medical_history=row_dict["medical_history"],
                reason=row_dict["reason"],
                mobility_raw=row_dict["mobility"],
                simulated_situation=row_dict["simulated_situation"],
                risk_score=score,
                risk_level=risk_level,
                flags=flags,
                hendrich2=hendrich2,
                has_fall_history=has_fall_history,
                risk_reasons=reasons,
            )
        )
    return patients
