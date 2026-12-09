import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { PreferenciasService } from '../../servicios/preferencias.service';
import { ThemeService } from '../../servicios/theme.service';
import { COMBUSTIBLES } from '../../clases/combustibles';
import { IconoComponent } from '../../compartido/icono/icono.component';

@Component({
  selector: 'app-toolbar',
  templateUrl: './toolbar.component.html',
  styleUrl: './toolbar.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive, IconoComponent]
})
export class ToolbarComponent {
  private readonly preferencias = inject(PreferenciasService);
  private readonly tema = inject(ThemeService);

  readonly combustibles = COMBUSTIBLES;
  readonly modoOscuro = this.tema.darkMode;

  private readonly elemento = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // Con ocho combustibles las pestañas no caben en un móvil y se desplazan en horizontal. Al
    // entrar por un enlace a /glp, la pestaña activa quedaba fuera de la vista.
    // RouterLinkActive pone la clase en una microtarea tras NavigationEnd: hay que esperar al
    // siguiente fotograma o se desplaza hacia la pestaña anterior.
    let primera = true;
    afterNextRender(() => requestAnimationFrame(() => this.mostrarPestanaActiva('instant')));
    inject(Router).events.pipe(
      filter(evento => evento instanceof NavigationEnd),
      takeUntilDestroyed(inject(DestroyRef))
    ).subscribe(() => {
      const comportamiento: ScrollBehavior = primera ? 'instant' : 'smooth';
      primera = false;
      requestAnimationFrame(() => this.mostrarPestanaActiva(comportamiento));
    });
  }

  private mostrarPestanaActiva(behavior: ScrollBehavior) {
    const activa = this.elemento.nativeElement.querySelector<HTMLElement>('.pestana-activa');
    const envoltorio = activa?.closest<HTMLElement>('.pestanas');
    if (!activa || !envoltorio) {
      return;
    }
    // Se desplaza solo la barra de pestañas, no la página (scrollIntoView movería las dos).
    const desplazamiento = activa.getBoundingClientRect().left - envoltorio.getBoundingClientRect().left;
    const destino = envoltorio.scrollLeft + desplazamiento - (envoltorio.clientWidth - activa.offsetWidth) / 2;
    envoltorio.scrollTo({ left: Math.max(0, destino), behavior });
  }

  protected alternarTema() {
    this.tema.toggle();
  }

  protected seleccionarFavoritos() {
    this.preferencias.set('toolbar', 'favoritos');
  }
}
