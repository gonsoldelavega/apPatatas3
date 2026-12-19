import { contactPeopleApi, contactsApi } from "../api/services";
import { askChoice, showNotice } from "../ui/dialogs";
import { whatsappUrl } from "../utils/phone";

export interface ReminderTarget {
  phone: string;
  name: string | null;
}

/** Elige a quién escribir (dueño, encargado o el propio cliente). null si no hay móvil o se cancela. */
export async function chooseReminderTarget(contactId: string): Promise<ReminderTarget | null> {
  const [contact, people] = await Promise.all([
    contactsApi.get(contactId),
    contactPeopleApi.list(contactId).catch(() => ({ items: [] })),
  ]);
  const targets: Array<ReminderTarget & { label: string }> = [];
  for (const person of people.items) {
    if (person.phone && whatsappUrl(person.phone)) {
      targets.push({ label: `${person.name}${person.role ? ` (${person.role})` : ""} · ${person.phone}`, phone: person.phone, name: person.name });
    }
  }
  if (contact.phone && whatsappUrl(contact.phone)) {
    targets.push({ label: `${contact.tradeName || contact.legalName} · ${contact.phone}`, phone: contact.phone, name: null });
  }
  if (targets.length === 0) {
    await showNotice("Este cliente no tiene ningún móvil apuntado. Añádelo en su ficha (Personas de contacto).");
    return null;
  }
  if (targets.length === 1) return targets[0]!;
  const choice = await askChoice(
    "¿A quién le escribo?",
    targets.map((item, index) => ({ value: String(index), label: item.label })),
  );
  return choice === null ? null : targets[Number(choice)]!;
}
