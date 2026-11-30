import { PE_CHECKLISTS } from "./pocketEngineerSkills";
import type { Role } from "./roster";

/** Quality checklists per role: the Pocket Engineer playbook (see docs/employee_skills.md). */
export const EMPLOYEE_CHECKLISTS: Record<Role, readonly string[]> = PE_CHECKLISTS;
