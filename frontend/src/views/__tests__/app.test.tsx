import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../App';

describe('Dashboard Infirmière & Tablette Patient', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('affiche les 20 chambres triées par % décroissant et gère la confirmation sans petit texte gris', () => {
    render(<App />);

    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(screen.queryByText(/simulé|démo|prototype/i)).not.toBeInTheDocument();

    const grid = screen.getByRole('region', { name: /Grille des 20 chambres/i });
    const cells = within(grid).getAllByRole('button');
    expect(cells).toHaveLength(20);

    // Tri par pourcentage décroissant : 214 (92 %), 205 (64 %), 211 (42 %), et 208 hors ligne en fin
    expect(cells[0]).toHaveAccessibleName(/Chambre 214/i);
    expect(cells[0]).toHaveAccessibleName(/92 pour cent/i);
    expect(cells[1]).toHaveAccessibleName(/Chambre 205/i);
    expect(cells[19]).toHaveAccessibleName(/Chambre 208/i);
    expect(cells[19]).toHaveAccessibleName(/capteur hors ligne/i);

    // Progression sémantique du chiffre % : vert (calme) -> jaune (niv 1) -> orange (niv 2) -> rouge (niv 3)
    expect(cells[0].querySelector('.room-percent-alert')).toBeInTheDocument();
    expect(cells[1].querySelector('.room-percent-lvl-2')).toBeInTheDocument();
    expect(cells[2].querySelector('.room-percent-lvl-1')).toBeInTheDocument();
    expect(cells[3].querySelector('.room-percent-lvl-0')).toBeInTheDocument();
    expect(cells[19].querySelector('.room-percent-offline')).toBeInTheDocument();

    // Ouvrir Scénarios et lancer Chute (chambre 203 -> niveau 3 Alerte)
    fireEvent.click(screen.getByRole('button', { name: /^Scénarios$/i }));
    expect(screen.queryByText(/simulé|démo|prototype/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Chute \(Niv\. 3\)$/i }));
    const updatedCells = within(grid).getAllByRole('button');
    const room203Btn = updatedCells.find((b) =>
      (b.getAttribute('aria-label') ?? '').includes('Chambre 203')
    );
    expect(room203Btn).toBeDefined();
    expect(room203Btn!.getAttribute('aria-label')).toMatch(/Alerte/i);
    expect(room203Btn!.getAttribute('aria-label')).not.toMatch(/chute détectée/i);

    // Ouvrir le détail et confirmer
    fireEvent.click(room203Btn!);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: /Chambre 203/i })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Alerte confirmée/i }));
    expect(within(dialog).getByText(/Alerte confirmée par un soignant/i)).toBeInTheDocument();
  });

  it('tablette /appareil/203 : veille apaisante par défaut -> réveil sur seuil % -> 3 smileys -> 6 besoins', () => {
    window.history.pushState({}, '', '/appareil/203');
    render(<App />);

    // Par défaut (chambre 203 à 10 % < seuil 60 %), fond d'écran apaisant + bouton "Besoin d'aide ?"
    expect(screen.getByRole('region', { name: /Écran de veille apaisant/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Besoin d'aide \?/i })).toBeInTheDocument();
    expect(screen.queryByText(/simulé|démo|prototype/i)).not.toBeInTheDocument();

    // Dépasser le seuil (78 % >= 60 %) réveille automatiquement avec les 3 boutons tactiles (sans détection vocale)
    fireEvent.click(screen.getAllByRole('button', { name: /^Alerte 78 %$/i })[0]);
    expect(screen.getByRole('heading', { name: /Comment vous sentez-vous \?/i })).toBeInTheDocument();
    expect(screen.queryByText(/à voix haute/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Bien$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Moyen$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Pas bien$/i })).toBeInTheDocument();

    // Taper "Moyen" ouvre les 6 besoins, puis "Toilettes" prévient l'équipe
    fireEvent.click(screen.getByRole('button', { name: /^Moyen$/i }));
    expect(screen.getByRole('heading', { name: /De quoi avez-vous besoin \?/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Toilettes$/i }));
    expect(screen.getByRole('heading', { name: /Équipe prévenue/i })).toBeInTheDocument();
    expect(screen.getByText(/^Toilettes$/i)).toBeInTheDocument();

    // Retour veille puis déclenchement + "Pas bien"
    fireEvent.click(screen.getByRole('button', { name: /Retour veille/i }));
    expect(screen.getByRole('region', { name: /Écran de veille apaisant/i })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /^Alerte 78 %$/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: /^Pas bien$/i }));
    expect(screen.getByRole('heading', { name: /Équipe prévenue/i })).toBeInTheDocument();
  });

  it('boîtier Guardian /boitier : Espace Infirmier (30 patients, Hendrich II, Analytique) & mode Sourd P024', () => {
    window.history.pushState({}, '', '/boitier');
    render(<App />);

    // Ouvrir l'Espace Infirmier depuis le boîtier
    fireEvent.click(screen.getByRole('button', { name: /Ouvrir l'Espace Infirmier/i }));
    const dialog = screen.getByRole('dialog', { name: /Espace Infirmier Guardian 60 GHz/i });
    expect(within(dialog).getByText(/Score officiel Hendrich II/i)).toBeInTheDocument();

    // Sélectionner P024 (Sourd) puis déclencher Bord du lit depuis l'onglet Analytique
    fireEvent.click(within(dialog).getByRole('button', { name: /P024/i }));
    fireEvent.click(within(dialog).getByRole('tab', { name: /Analytique & Radar/i }));
    expect(within(dialog).getByText(/Télémétrie Radar 60 GHz/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /Bord du lit/i }));

    // L'écran boîtier passe automatiquement en mode Sourd Haute Visibilité (audio coupé)
    expect(screen.getByText(/AUDIO COUPÉ · ALERTE VISUELLE HAUTE VISIBILITÉ/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /RESTEZ AU LIT — AIDE EN ROUTE/i })).toBeInTheDocument();
    expect(screen.queryByText(/simulé|démo|prototype/i)).not.toBeInTheDocument();
  });
});
