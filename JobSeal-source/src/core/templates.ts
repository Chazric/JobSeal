import type { Job, Lang } from './types';

type L = [en: string, fr: string, es: string];

export interface Template {
  id: string;
  name: L;
  quantity: boolean;
  defaultUnit: string;
  checklist: { id: string; label: L }[];
}

const C = (id: string, en: string, fr: string, es: string) => ({ id, label: [en, fr, es] as L });

const SITE_BEFORE = C('site_before', 'Site condition photographed before work', 'Site photographié avant les travaux', 'Sitio fotografiado antes del trabajo');
const EXISTING_DAMAGE = C('existing_damage', 'Pre-existing damage noted (driveway, lawn, curb, building)', 'Dommages existants notés (allée, pelouse, bordure, bâtiment)', 'Daños previos anotados (entrada, césped, bordillo, edificio)');
const SITE_AFTER = C('site_after', 'Site condition photographed after work', 'Site photographié après les travaux', 'Sitio fotografiado después del trabajo');
const CUSTOMER_ON_SITE = C('customer_on_site', 'Customer or representative present', 'Client ou représentant présent', 'Cliente o representante presente');

export const TEMPLATES: Template[] = [
  {
    id: 'dump_truck', name: ['Dump truck delivery', 'Livraison camion-benne', 'Entrega en volquete'], quantity: true, defaultUnit: 'yd3',
    checklist: [SITE_BEFORE, EXISTING_DAMAGE,
      C('drop_location', 'Drop location confirmed with customer', 'Emplacement de déchargement confirmé', 'Lugar de descarga confirmado'),
      C('scale_ticket', 'Scale ticket photographed', 'Ticket de pesée photographié', 'Ticket de báscula fotografiado'),
      C('overhead_clear', 'Overhead lines / obstacles checked', 'Lignes aériennes / obstacles vérifiés', 'Cables aéreos / obstáculos revisados'),
      SITE_AFTER],
  },
  {
    id: 'rolloff', name: ['Roll-off dumpster', 'Benne roll-off', 'Contenedor roll-off'], quantity: true, defaultUnit: 'yd3',
    checklist: [SITE_BEFORE, EXISTING_DAMAGE,
      C('boards_used', 'Protective boards placed under rails', 'Planches de protection sous les rails', 'Tablas protectoras bajo los rieles'),
      C('placement_ok', 'Placement approved by customer', 'Emplacement approuvé par le client', 'Ubicación aprobada por el cliente'),
      C('fill_level', 'Fill level photographed at pickup', 'Niveau de remplissage photographié', 'Nivel de llenado fotografiado'),
      C('prohibited_items', 'No prohibited items visible', 'Aucun objet interdit visible', 'Sin artículos prohibidos visibles'),
      SITE_AFTER],
  },
  {
    id: 'aggregate', name: ['Gravel / sand / mulch delivery', 'Livraison gravier / sable / paillis', 'Entrega de grava / arena / mantillo'], quantity: true, defaultUnit: 'ton',
    checklist: [SITE_BEFORE, EXISTING_DAMAGE,
      C('material_matches', 'Material matches the order', 'Matériau conforme à la commande', 'Material coincide con el pedido'),
      C('scale_ticket', 'Scale ticket photographed', 'Ticket de pesée photographié', 'Ticket de báscula fotografiado'),
      C('pile_photo', 'Delivered pile photographed', 'Tas livré photographié', 'Montón entregado fotografiado'),
      SITE_AFTER],
  },
  {
    id: 'lumber', name: ['Lumber delivery', 'Livraison de bois', 'Entrega de madera'], quantity: true, defaultUnit: 'bundle',
    checklist: [SITE_BEFORE, EXISTING_DAMAGE,
      C('order_matches', 'Sizes, grade and count match the order', 'Dimensions, qualité et quantité conformes à la commande', 'Medidas, grado y cantidad coinciden con el pedido'),
      C('lumber_condition', 'Lumber condition photographed (wet, warped, split)', 'État du bois photographié (humide, gauchi, fendu)', 'Estado de la madera fotografiado (mojada, torcida, rajada)'),
      C('drop_location', 'Drop location confirmed with customer', 'Emplacement de déchargement confirmé', 'Lugar de descarga confirmado'),
      C('stack_photo', 'Delivered stack photographed', 'Pile livrée photographiée', 'Pila entregada fotografiada'),
      C('delivery_ticket', 'Invoice or delivery ticket photographed', 'Facture ou bon de livraison photographié', 'Factura o nota de entrega fotografiada'),
      SITE_AFTER],
  },
  {
    id: 'construction', name: ['Construction / subcontract work', 'Travaux de construction / sous-traitance', 'Construcción / subcontrato'], quantity: true, defaultUnit: 'unit',
    checklist: [SITE_BEFORE, EXISTING_DAMAGE,
      C('scope_complete', 'Scope of work completed', 'Travaux prévus terminés', 'Alcance del trabajo completado'),
      C('area_clean', 'Work area cleaned', 'Zone de travail nettoyée', 'Área de trabajo limpia'),
      C('safety_ok', 'Site left safe', 'Site laissé en sécurité', 'Sitio dejado seguro'),
      SITE_AFTER, CUSTOMER_ON_SITE],
  },
  {
    id: 'solar_electrical', name: ['Solar / electrical install', 'Installation solaire / électrique', 'Instalación solar / eléctrica'], quantity: true, defaultUnit: 'unit',
    checklist: [SITE_BEFORE, EXISTING_DAMAGE,
      C('panel_labels', 'Panel / equipment labels photographed', 'Étiquettes panneau / équipement photographiées', 'Etiquetas de panel / equipo fotografiadas'),
      C('wiring_photo', 'Wiring photographed before closing', 'Câblage photographié avant fermeture', 'Cableado fotografiado antes de cerrar'),
      C('system_tested', 'System tested and operating', 'Système testé et fonctionnel', 'Sistema probado y funcionando'),
      SITE_AFTER],
  },
  {
    id: 'cleaning', name: ['Cleaning / maintenance', 'Nettoyage / maintenance', 'Limpieza / mantenimiento'], quantity: false, defaultUnit: 'h',
    checklist: [SITE_BEFORE,
      C('areas_done', 'All scheduled areas completed', 'Toutes les zones prévues terminées', 'Todas las áreas programadas completadas'),
      C('supplies_restocked', 'Supplies restocked', 'Fournitures réapprovisionnées', 'Suministros repuestos'),
      C('issues_reported', 'Issues found reported in notes', 'Problèmes signalés dans les notes', 'Problemas reportados en notas'),
      SITE_AFTER],
  },
  {
    id: 'landscaping', name: ['Landscaping / property service', 'Aménagement paysager / entretien', 'Jardinería / servicio de propiedad'], quantity: true, defaultUnit: 'yd3',
    checklist: [SITE_BEFORE, EXISTING_DAMAGE,
      C('service_done', 'Service completed as ordered', 'Service effectué selon la commande', 'Servicio completado según pedido'),
      C('debris_removed', 'Debris removed / blown off', 'Débris enlevés', 'Escombros retirados'),
      SITE_AFTER],
  },
  {
    id: 'equipment', name: ['Equipment delivery / rental', 'Livraison / location de matériel', 'Entrega / alquiler de equipo'], quantity: true, defaultUnit: 'unit',
    checklist: [SITE_BEFORE, EXISTING_DAMAGE,
      C('equipment_condition', 'Equipment condition photographed (all sides)', 'État du matériel photographié (tous côtés)', 'Estado del equipo fotografiado (todos los lados)'),
      C('hour_meter', 'Hour meter / fuel level photographed', 'Compteur horaire / carburant photographié', 'Horómetro / combustible fotografiado'),
      C('operation_explained', 'Operation and safety explained', 'Fonctionnement et sécurité expliqués', 'Operación y seguridad explicadas'),
      SITE_AFTER],
  },
  {
    id: 'produce', name: ['Produce delivery', 'Livraison de fruits et légumes', 'Entrega de frutas y verduras'], quantity: true, defaultUnit: 'case',
    checklist: [
      C('order_matches', 'Items and count match the order', 'Articles et quantités conformes à la commande', 'Artículos y cantidad coinciden con el pedido'),
      C('produce_condition', 'Produce condition photographed at delivery', 'État des produits photographié à la livraison', 'Estado de los productos fotografiado en la entrega'),
      C('temperature_checked', 'Temperature checked and written in notes', 'Température vérifiée et inscrite dans les notes', 'Temperatura revisada y anotada en las notas'),
      C('rejected_noted', 'Damaged or rejected items noted', 'Articles endommagés ou refusés notés', 'Artículos dañados o rechazados anotados'),
      C('delivery_ticket', 'Invoice or delivery ticket photographed', 'Facture ou bon de livraison photographié', 'Factura o nota de entrega fotografiada'),
      C('storage_placed', 'Placed where the customer asked', 'Déposé à l’endroit demandé par le client', 'Colocado donde pidió el cliente'),
      CUSTOMER_ON_SITE],
  },
  {
    id: 'general', name: ['General job', 'Travail général', 'Trabajo general'], quantity: true, defaultUnit: 'unit',
    checklist: [SITE_BEFORE, EXISTING_DAMAGE, C('work_done', 'Work completed', 'Travail terminé', 'Trabajo completado'), SITE_AFTER, CUSTOMER_ON_SITE],
  },
];

const IDX: Record<Lang, number> = { en: 0, fr: 1, es: 2 };

export const tl = (l: L, lang: Lang) => l[IDX[lang]] || l[0];

export function getTemplate(id: string): Template {
  return TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[TEMPLATES.length - 1];
}

export const CUSTOM_TYPE_MAX = 40;

export const cleanCustomType = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, CUSTOM_TYPE_MAX).trim();

export const jobTypeName = (job: Pick<Job, 'templateId' | 'customType'>, lang: Lang) =>
  job.customType || tl(getTemplate(job.templateId).name, lang);

export const QTY_UNITS = ['yd3', 'm3', 'ton', 't', 'load', 'h', 'unit', 'case', 'pallet', 'bundle', 'bd ft', 'pc', 'lb', 'kg', 'ft2', 'm2'];
