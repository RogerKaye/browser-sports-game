import type { Rng } from '../rng';

interface NamePool {
  nationality: string;
  weight: number;
  first: readonly string[];
  last: readonly string[];
}

const w = (s: string): string[] => s.split(' ');

const POOLS: readonly NamePool[] = [
  {
    nationality: 'ENG', weight: 38,
    first: w('Jack Harry Oliver Charlie Thomas George Alfie Callum Reece Lewis Jordan Mason Tyler Nathan Kieran Ellis Toby Rhys Declan Marcus Aaron Joel Connor Dominic Elliot Freddie Isaac Jude Leon Miles'),
    last: w('Ashworth Barlow Brooks Calloway Crawley Dunmore Eastwood Fairclough Garrick Hale Hargrove Holloway Kendrick Langley Marlowe Norcross Oakes Pemberton Prescott Radley Redfern Sherwin Stanton Thorne Underhill Vance Wakefield Whitlock Winslow Yardley'),
  },
  {
    nationality: 'SCO', weight: 5,
    first: w('Ewan Fraser Callum Hamish Rory Craig Angus Lachlan Finlay Struan'),
    last: w('Abernathy Buchan Drummond Farquhar Galbraith Kinnaird Lockhart McAllan Strachan Urquhart'),
  },
  {
    nationality: 'IRL', weight: 5,
    first: w('Cian Oisin Eoin Declan Padraig Niall Ronan Darragh Fionn Killian'),
    last: w('Brannigan Corrigan Devane Fallon Geraghty Hanlon Keady Moriarty Rafferty Tierney'),
  },
  {
    nationality: 'FRA', weight: 10,
    first: w('Lucas Hugo Theo Mathis Enzo Bastien Loic Yanis Moussa Remy Antoine Corentin'),
    last: w('Beaumont Carrel Delacourt Fournel Garnier Lacombe Marchetal Perrault Roussel Sauvage Diakhate Traorel'),
  },
  {
    nationality: 'ESP', weight: 9,
    first: w('Alvaro Pablo Sergio Iker Hugo Marcos Adrian Ruben Diego Javier Unai Nicolas'),
    last: w('Aguirre Barrios Calderon Delgado Escobar Fuentes Herrero Ibarra Montoya Quintero Salcedo Zubieta'),
  },
  {
    nationality: 'BRA', weight: 9,
    first: w('Caio Davi Felipe Gustavo Igor Leandro Mateus Rafael Thiago Vinicius Wesley Yuri'),
    last: w('Almeida Barreto Cardoso Duarte Fagundes Guimar Lacerda Macedo Nogueira Peixoto Siqueira Teles'),
  },
  {
    nationality: 'GER', weight: 7,
    first: w('Jonas Lukas Finn Niklas Moritz Tim Felix Jannik Leon Maximilian'),
    last: w('Albrecht Brandt Dietz Eberhard Falkner Hartwig Kessel Lindner Reinhart Vogt'),
  },
  {
    nationality: 'NED', weight: 6,
    first: w('Daan Sem Bram Thijs Luuk Jesse Stijn Ruben Joris Koen'),
    last: w('Bakker DeWit Hoekstra Kuiper Meijer Postma Smeets VanDijken Verhoef Zijlstra'),
  },
  {
    nationality: 'NGA', weight: 6,
    first: w('Chidi Emeka Tunde Kelechi Obinna Sola Uche Femi Ikenna Dayo'),
    last: w('Adeyemi Balogun Chukwu Eze Ibekwe Nwosu Obaseki Okafor Olawale Umeh'),
  },
  {
    nationality: 'DEN', weight: 5,
    first: w('Mikkel Rasmus Emil Magnus Anders Frederik Jeppe Kasper Soren Viktor'),
    last: w('Andersen Bruun Dalgaard Frandsen Holm Iversen Kjaer Lindberg Mortensen Skov'),
  },
];

const WEIGHTED_POOLS = POOLS.map((item) => ({ item, weight: item.weight }));

export function generateName(rng: Rng): { firstName: string; lastName: string; nationality: string } {
  const pool = rng.weightedPick(WEIGHTED_POOLS);
  return { firstName: rng.pick(pool.first), lastName: rng.pick(pool.last), nationality: pool.nationality };
}

export interface ClubIdentity {
  city: string;
  name: string;
  shortName: string;
  stadium: string;
}

const id = (city: string, suffix: string, shortName: string, stadium: string): ClubIdentity => ({
  city, name: suffix ? `${city} ${suffix}` : city, shortName, stadium,
});

export const CLUB_IDENTITIES: readonly ClubIdentity[] = [
  id('Northgate', 'City', 'NOR', 'Crown Road'),
  id('Ashbourne', 'United', 'ASH', 'The Foundry'),
  id('Kingsport', 'Athletic', 'KIN', 'Harbour Park'),
  id('Westmoor', 'Rovers', 'WES', 'Moor Lane'),
  id('Eastvale', 'FC', 'EAS', 'Vale Stadium'),
  id('Ravenshire', 'Town', 'RAV', 'Raven Hill'),
  id('Stonebridge', 'Albion', 'STO', 'Bridge End'),
  id('Millhaven', 'Wanderers', 'MIL', 'Mill Street'),
  id('Dunmere', 'United', 'DUN', 'Lakeside'),
  id('Portwick', 'Mariners', 'POR', 'Dockside Arena'),
  id('Hartwell', 'City', 'HAR', 'Hart Park'),
  id('Redcliff', 'FC', 'RED', 'Clifftop Stadium'),
  id('Oakhurst', 'Rangers', 'OAK', 'The Oaks'),
  id('Silverton', 'Town', 'SIL', 'Sterling Way'),
  id('Blackfen', 'Athletic', 'BLA', 'Fen Road'),
  id('Thornbury', 'County', 'THO', 'Thorn Lane'),
  id('Greywater', 'United', 'GRE', 'Riverside Ground'),
  id('Fairholm', 'Albion', 'FAI', 'Holm Park'),
  id('Coldharbour', 'City', 'COL', 'Beacon Stadium'),
  id('Wyndale', 'Rovers', 'WYN', 'Dale View'),
];
