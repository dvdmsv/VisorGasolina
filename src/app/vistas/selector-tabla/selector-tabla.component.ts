import { DecimalPipe } from '@angular/common';
import { PrecioPipe } from '../../compartido/precio.pipe';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { DestroyRef } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { forkJoin, map } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { diaSiNoEsHoy } from '../../clases/fecha-api';
import { Gasolinera } from '../../clases/gasolinera';
import { Localidad } from '../../clases/localidad';
import { Provincia } from '../../clases/provincia';
import { COMBUSTIBLES, campoCombustibleValido, esCarburante, etiquetaCombustible, productoDeCombustible } from '../../clases/combustibles';
import { comoNombrePropio, mapearGasolineras, mapearLocalidades, mapearProvincias, precioMedio } from '../../clases/mapeo';
import { provinciasCercanas } from '../../clases/limites-provincias';
import { RADIOS_KM, RadioKm, margenEnGrados, radioValido } from '../../clases/radio';
import { Apertura, estadoApertura } from '../../clases/horario';
import { CriterioOrden, ETIQUETAS_ORDEN, criterioEfectivo, criteriosDisponibles, masBarata, ordenar } from '../../clases/orden';
import { paraBuscar } from '../../clases/texto';
import { ApiGasolinerasService, CAMPO_PRECIO_PRODUCTO } from '../../servicios/api-gasolineras.service';
import { AlertasService } from '../../servicios/alertas.service';
import { FavoritosService } from '../../servicios/favoritos.service';
import { PreferenciasService } from '../../servicios/preferencias.service';
import { UbicacionService } from '../../servicios/ubicacion.service';
import { PantallaService } from '../../servicios/pantalla.service';
import { IconoComponent } from '../../compartido/icono/icono.component';
import { SelectBuscableComponent } from '../../compartido/select-buscable/select-buscable.component';
import { MapaGasolinerasComponent } from '../../compartido/mapa-gasolineras/mapa-gasolineras.component';
import { FichaGasolineraComponent } from '../../compartido/ficha-gasolinera/ficha-gasolinera.component';

/** Estado de la vista de resultados. */
type EstadoCarga = 'inicial' | 'cargando' | 'listo' | 'error';

/** Forma de ver los resultados. */
export type FormaDeVer = 'lista' | 'mapa';


@Component({
  selector: 'app-selector-tabla',
  templateUrl: './selector-tabla.component.html',
  styleUrl: './selector-tabla.component.scss',
  imports: [
    IconoComponent, FormsModule, SelectBuscableComponent, PrecioPipe, DecimalPipe,
    MapaGasolinerasComponent, FichaGasolineraComponent
  ],
  providers: [DecimalPipe],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SelectorTablaComponent implements OnInit {
  private readonly api = inject(ApiGasolinerasService);
  private readonly preferencias = inject(PreferenciasService);
  private readonly favoritos = inject(FavoritosService);
  private readonly ubicacion = inject(UbicacionService);
  private readonly alertas = inject(AlertasService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly ruta = inject(ActivatedRoute);

  /** Tabla en pantallas anchas, tarjetas en estrechas: solo se dibuja una. */
  readonly esEscritorio = inject(PantallaService).esEscritorio;

  // --- Datos de los selectores ---
  readonly provincias = signal<Provincia[]>([]);
  readonly localidades = signal<Localidad[]>([]);

  readonly nombreProvincia = (provincia: Provincia) => provincia.Provincia;
  readonly nombreLocalidadOpcion = (localidad: Localidad) => localidad.Localidad;
  readonly idDeProvincia = (provincia: Provincia) => provincia.IDProvincia;
  readonly idDeLocalidad = (localidad: Localidad) => localidad.IDMunicipio;

  /** Lista o mapa, recordado entre visitas. */
  readonly vista = signal<FormaDeVer>(this.preferencias.get('vista') === 'mapa' ? 'mapa' : 'lista');

  /** Punto a marcar en el mapa; solo lo hay tras una búsqueda por ubicación. */
  readonly posicionUsuario = this.ubicacion.ultimaPosicion;

  /** Zona elegida, para que los desplegables la muestren tras recrearse la vista. */
  readonly idProvinciaElegida = signal('');
  readonly idMunicipioElegido = signal('');

  /**
   * Con una localidad concreta elegida, repetirla en cada resultado no aporta nada y
   * además la API la escribe sin tilde en las estaciones («AGREDA» frente a «Ágreda»).
   */
  readonly mostrarLocalidad = computed(() => this.idMunicipioElegido() === '');

  // --- Resultados ---
  private readonly resultados = signal<Gasolinera[]>([]);
  readonly estado = signal<EstadoCarga>('inicial');
  readonly busquedaPorUbicacion = signal(false);
  readonly fechaActualizacion = signal('');
  readonly nombreLocalidad = signal('');

  // --- Filtro, paginación y calculadora ---
  readonly filtroNombre = signal('');

  /**
   * Hora actual. Avanza cada minuto para que «abierta» o «cerrada» no se quede antigua con la
   * página abierta (ver el constructor).
   */
  readonly ahora = signal(new Date());
  /** Solo quita las que se sabe que están cerradas: las de horario desconocido se quedan. */
  readonly soloAbiertas = signal(this.preferencias.get('soloAbiertas') === '1');
  readonly pagina = signal(1);

  /** Gasolinera cuya ficha con el histórico está abierta, o null si no hay ninguna. */
  readonly fichaAbierta = signal<Gasolinera | null>(null);
  readonly tamanoPagina = signal(10);
  readonly modoCalculadora = signal(false);
  readonly consumo = signal(6.5);
  readonly litros = signal(40);

  /**
   * Orden elegido por el usuario y recordado entre visitas. Si no se puede aplicar (la distancia
   * sin búsqueda por ubicación, el coste sin calculadora), manda el de siempre.
   */
  private readonly ordenElegido = signal(this.preferencias.get('orden'));
  private readonly contextoOrden = computed(() => ({
    porUbicacion: this.busquedaPorUbicacion(),
    calculadora: this.modoCalculadora()
  }));
  readonly ordenesDisponibles = computed(() => criteriosDisponibles(this.contextoOrden()));
  readonly orden = computed(() => criterioEfectivo(this.ordenElegido(), this.contextoOrden()));
  readonly etiquetasOrden = ETIQUETAS_ORDEN;


  /** Segmento de la URL: todas las rutas de combustible comparten componente. */
  private readonly segmentoRuta = toSignal(
    this.ruta.url.pipe(map(segmentos => segmentos[0]?.path ?? '')),
    { initialValue: '' }
  );

  /**
   * Radio de «cerca de mí», elegido por el usuario y recordado entre visitas. Antes eran 20 km
   * fijos.
   */
  readonly radioKm = signal<RadioKm>(radioValido(this.preferencias.get('radio')));
  readonly radios = RADIOS_KM;
  readonly combustible = this.preferencias.combustible;
  readonly etiquetaGasolina = computed(() => etiquetaCombustible(this.combustible()));
  /** Con el AdBlue no hay trayecto que sumar: la calculadora se oculta. */
  readonly esCarburante = computed(() => esCarburante(this.combustible()));

  readonly precioMedio = computed(() => precioMedio(this.resultados()));

  /** La API devuelve «21/09/2026 10:16:17»; en pantalla basta la hora. */
  readonly horaActualizacion = computed(() => {
    const partes = this.fechaActualizacion().split(' ');
    const hora = partes.length > 1 ? partes[1] : '';
    return hora.split(':').slice(0, 2).join(':');
  });

  /**
   * Día de los precios si no son de hoy («16 de diciembre»): cuando el Ministerio no publica el
   * listado del momento, la API de este proyecto entrega el del último día publicado.
   */
  readonly diaDatos = computed(() => diaSiNoEsHoy(this.fechaActualizacion(), this.ahora()));

  /** Resultados tras el filtro por nombre y, si procede, el cálculo de coste del trayecto. */
  readonly gasolineras = computed(() => {
    const busqueda = paraBuscar(this.filtroNombre().trim());
    const porNombre = busqueda === ''
      ? this.resultados()
      : this.resultados().filter(g => paraBuscar(g.rotulo).includes(busqueda));
    // `ahora` solo se lee con el filtro activo: así el resto del tiempo el reloj no recalcula
    // la lista cada minuto.
    const filtradas = this.soloAbiertas()
      ? porNombre.filter(g => estadoApertura(g.horario, this.ahora(), g.idProvincia).estado !== 'cerrada')
      : porNombre;

    const conCostes = this.modoCalculadora()
      ? this.ubicacion.calcularCostes(filtradas, { consumo: this.consumo(), litros: this.litros() })
      : filtradas;
    return ordenar(conCostes, this.orden());
  });

  /** Total sin filtrar, para poder decir «12 de 41» y que la media cuadre. */
  readonly totalSinFiltro = computed(() => this.resultados().length);
  readonly hayFiltroNombre = computed(() => this.filtroNombre().trim() !== '');
  readonly hayFiltro = computed(() => this.hayFiltroNombre() || this.soloAbiertas());

  /**
   * Recuento en una sola cadena. En la plantilla, los saltos de línea de un bloque @if
   * se convertían en un espacio antes de la coma siguiente.
   */
  readonly resumenRecuento = computed(() => {
    const total = this.totalSinFiltro();
    const palabra = total === 1 ? 'estación' : 'estaciones';

    if (this.hayFiltro() && this.gasolineras().length !== total) {
      return `${this.gasolineras().length} de ${total} ${palabra}`;
    }
    if (this.busquedaPorUbicacion()) {
      return `${total} ${palabra} a menos de ${this.radioKm()} km`;
    }
    return `${total} ${palabra}`;
  });

  /**
   * Lo que se le dice a un lector de pantalla cuando cambian los resultados. Sin esto, quien
   * navega sin ver la pantalla no se entera de que la búsqueda ha terminado ni de cuántas
   * gasolineras hay: el contenido cambia en silencio.
   */
  readonly anuncio = computed(() => {
    switch (this.estado()) {
      case 'cargando':
        return 'Buscando gasolineras';
      case 'error':
        return 'No se han podido cargar los precios';
      case 'listo': {
        const total = this.gasolineras().length;
        if (total === 0) {
          return 'Ninguna gasolinera coincide con el filtro';
        }
        // La más barata por precio, no la primera de la lista: con el orden por distancia, la
        // primera es la más cercana.
        const barata = masBarata(this.gasolineras())!;
        return `${this.resumenRecuento()} en ${this.nombreLocalidad()}. ` +
          `La más barata, ${barata.rotulo}, a ${barata.precio.toFixed(3)} euros`;
      }
      default:
        return '';
    }
  });

  readonly totalPaginas = computed(() =>
    Math.max(1, Math.ceil(this.gasolineras().length / this.tamanoPagina()))
  );

  readonly gasolinerasPagina = computed(() => {
    const inicio = (this.pagina() - 1) * this.tamanoPagina();
    return this.gasolineras().slice(inicio, inicio + this.tamanoPagina());
  });

  readonly paginasVisibles = computed(() => {
    const total = this.totalPaginas();
    const actual = this.pagina();
    const desde = Math.max(1, Math.min(actual - 2, total - 4));
    const hasta = Math.min(total, desde + 4);
    return Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);
  });

  constructor() {
    const reloj = setInterval(() => this.ahora.set(new Date()), 60_000);
    this.destroyRef.onDestroy(() => clearInterval(reloj));

    // Cualquier cambio de filtro o de tamaño de página devuelve al principio del listado.
    effect(() => {
      this.filtroNombre();
      this.tamanoPagina();
      this.orden();
      this.soloAbiertas();
      this.pagina.set(1);
    });

    // La URL manda sobre la preferencia guardada: así un enlace a /gasolina95 muestra
    // gasolina 95 aunque la última visita fuese de diésel. Angular reutiliza el componente
    // al navegar entre combustibles, de modo que la recarga se dispara aquí.
    effect(() => {
      const ruta = this.segmentoRuta();

      // Solo la ruta debe disparar esto. Sin untracked, la lectura de la última posición
      // dentro de repetirUltimaConsulta suscribiría el efecto a un signal que la propia
      // búsqueda reescribe, y se repetiría sin fin.
      untracked(() => {
        const combustible = COMBUSTIBLES.find(c => c.ruta === ruta);
        if (!combustible) {
          return;
        }
        this.preferencias.set('gasolina', combustible.campoApi);
        this.preferencias.set('toolbar', combustible.ruta);
        if (!combustible.esCarburante) {
          this.modoCalculadora.set(false);
        }
        this.repetirUltimaConsulta();
      });
    });
  }

  ngOnInit() {
    this.cargarProvincias();
    this.nombreLocalidad.set(this.preferencias.get('Localidad'));

    const idProvincia = this.preferencias.get('IDProvincia');
    this.idProvinciaElegida.set(idProvincia);
    this.idMunicipioElegido.set(this.preferencias.get('IDMunicipio'));

    if (idProvincia !== '') {
      this.cargarLocalidades(idProvincia);
    }
  }

  /** Vuelve a pedir los datos de la última zona consultada con el combustible activo. */
  private repetirUltimaConsulta() {
    // Si la última búsqueda fue por ubicación, se rehace con ella: cambiar de
    // combustible no debe costar volver a buscar dónde estás.
    const posicion = this.ubicacion.ultimaPosicion();
    if (posicion !== null) {
      this.buscarCercanas(posicion.latitud, posicion.longitud);
      return;
    }

    const idMunicipio = this.preferencias.get('IDMunicipio');
    const idProvincia = this.preferencias.get('IDProvincia');

    if (idMunicipio !== '') {
      // El nombre guardado es el de la localidad elegida: la API escribe «Ágreda» en el
      // municipio y «AGREDA» en cada estación, y así no se pierde la tilde.
      this.getGasolinerasLocalidad(idMunicipio, this.preferencias.get('Localidad') || undefined);
    } else if (idProvincia !== '') {
      this.getGasolinerasProvincia(idProvincia);
    }
  }

  // --- Carga de datos ---

  private cargarProvincias() {
    this.api.getProvincias()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: provincias => this.provincias.set(mapearProvincias(provincias)),
        error: error => this.avisarDeFallo(error)
      });
  }

  seleccionarProvincia(provincia: Provincia) {
    this.preferencias.set('IDMunicipio', '');
    this.preferencias.set('IDProvincia', provincia.IDProvincia);
    this.idProvinciaElegida.set(provincia.IDProvincia);
    this.idMunicipioElegido.set('');
    this.localidades.set([]);
    this.getGasolinerasProvincia(provincia.IDProvincia);
    this.cargarLocalidades(provincia.IDProvincia);
  }

  private cargarLocalidades(idProvincia: string) {
    this.api.getLocalidades(idProvincia)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: respuesta => this.localidades.set(mapearLocalidades(respuesta)),
        error: error => this.avisarDeFallo(error)
      });
  }

  getGasolinerasProvincia(idProvincia: string) {
    this.prepararCarga();
    const campo = campoCombustibleValido(this.preferencias.get('gasolina'));

    this.api.getGasolinerasProvincia(idProvincia)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: respuesta => {
          const gasolineras = mapearGasolineras(
            respuesta.ListaEESSPrecio,
            campo,
            estacion => estacion.IDProvincia === idProvincia
          );
          this.publicarResultados(gasolineras, respuesta.Fecha, gasolineras[0]?.provincia ?? '');
        },
        error: error => this.avisarDeFallo(error)
      });
  }

  /**
   * El nombre lo pone la localidad elegida, no la primera gasolinera: la API escribe
   * «Ágreda» en el municipio pero «AGREDA» en la estación, y quedarían desacompasados.
   */
  seleccionarLocalidad(localidad: Localidad) {
    this.getGasolinerasLocalidad(localidad.IDMunicipio, localidad.Localidad);
  }

  getGasolinerasLocalidad(idMunicipio: string, nombre?: string) {
    this.prepararCarga();
    const campo = campoCombustibleValido(this.preferencias.get('gasolina'));

    this.api.getGasolinerasLocalidad(idMunicipio)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: respuesta => {
          const gasolineras = mapearGasolineras(
            respuesta.ListaEESSPrecio,
            campo,
            estacion => estacion.IDMunicipio === idMunicipio
          );
          this.preferencias.set('IDMunicipio', idMunicipio);
          this.idMunicipioElegido.set(idMunicipio);
          this.publicarResultados(gasolineras, respuesta.Fecha, nombre ?? gasolineras[0]?.localidad ?? '');
        },
        error: error => this.avisarDeFallo(error)
      });
  }

  private prepararCarga() {
    this.estado.set('cargando');
    this.busquedaPorUbicacion.set(false);
    this.ubicacion.olvidarPosicion();
  }

  private publicarResultados(gasolineras: Gasolinera[], fecha: string, nombre: string) {
    nombre = comoNombrePropio(nombre);
    this.resultados.set([...gasolineras].sort((a, b) => a.precio - b.precio));
    // Los favoritos guardados antes de que el modelo tuviera IDEESS se completan con este
    // listado, que es lo que les permite abrir su histórico.
    this.favoritos.completarIdentificadores(gasolineras);
    this.fechaActualizacion.set(fecha);
    this.nombreLocalidad.set(nombre);
    this.preferencias.set('Localidad', nombre);
    this.pagina.set(1);
    this.estado.set('listo');
  }

  private avisarDeFallo(error: unknown) {
    console.error('Error consultando la API del Ministerio', error);
    this.resultados.set([]);
    // Estado propio: decir «no hay gasolineras con estos filtros» cuando la API ha
    // fallado confunde, porque el problema no está en lo que pidió el usuario.
    this.estado.set('error');
    this.alertas.error(
      'No se pudieron cargar los precios',
      'La API del Ministerio no ha respondido. Inténtalo de nuevo en unos minutos.'
    );
  }

  /** Reintenta la última consulta tras un fallo. */
  reintentar() {
    this.repetirUltimaConsulta();
  }

  // --- Búsqueda por ubicación ---

  async obtenerUbicacion() {
    try {
      const posicion = await this.ubicacion.obtenerPosicion();
      this.buscarCercanas(posicion.coords.latitude, posicion.coords.longitude);
    } catch (error) {
      // No se toca el estado: si ya había resultados en pantalla, siguen siendo válidos.
      this.alertas.aviso(
        'No pudimos localizarte',
        `${this.ubicacion.mensajeDeError(error)} Revisa los permisos de tu navegador.`
      );
    }
  }

  private buscarCercanas(latitud: number, longitud: number) {
    this.ubicacion.recordarPosicion(latitud, longitud);
    this.estado.set('cargando');
    this.busquedaPorUbicacion.set(true);
    // Los resultados ya no son de la provincia elegida: los desplegables se vacían para
    // no contradecir a la zona que se muestra. Las preferencias se conservan, de modo que
    // al recargar la página se recupera la última zona consultada.
    this.idProvinciaElegida.set('');
    this.idMunicipioElegido.set('');
    const idProducto = productoDeCombustible(this.preferencias.get('gasolina'));
    const radio = this.radioKm();
    const provincias = provinciasCercanas(latitud, longitud, radio);

    if (provincias.length === 0) {
      // Fuera de España no hay nada que pedir al Ministerio.
      this.estado.set('listo');
      this.resultados.set([]);
      this.busquedaPorUbicacion.set(false);
      this.alertas.aviso(
        'No hay estaciones cerca',
        'Esta aplicación solo cubre las gasolineras de España.'
      );
      return;
    }

    forkJoin(provincias.map(idProvincia => this.api.getGasolinerasProvinciaProducto(idProvincia, idProducto)))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: respuestas => {
          const estaciones = respuestas.flatMap(respuesta => respuesta.ListaEESSPrecio ?? []);

          // Se descarta primero por caja delimitadora, que es mucho más barato que
          // calcular la distancia real de cada estación de la provincia. La caja sale del
          // radio y de la latitud: un grado de longitud mide menos que uno de latitud.
          const margen = margenEnGrados(radio, latitud);
          const cercanas = mapearGasolineras(
            estaciones,
            CAMPO_PRECIO_PRODUCTO,
            estacion => {
              const lat = parseFloat(estacion.Latitud.replace(',', '.'));
              const lon = parseFloat(estacion['Longitud (WGS84)'].replace(',', '.'));
              return Math.abs(lat - latitud) <= margen.latitud && Math.abs(lon - longitud) <= margen.longitud;
            }
          )
            .map(gasolinera => ({
              ...gasolinera,
              distancia: parseFloat(
                this.ubicacion.calcularDistancia(latitud, longitud, gasolinera.latitud, gasolinera.longitud).toFixed(2)
              )
            }))
            .filter(gasolinera => (gasolinera.distancia ?? Infinity) < radio)
            // Sin tope de resultados: con el antiguo de 50, un radio amplio descartaba justo
            // las gasolineras baratas más lejanas, que es para lo que se amplía. La paginación
            // y el mapa ya aguantan cientos.
            .sort((a, b) => (a.distancia ?? 0) - (b.distancia ?? 0));

          this.resultados.set(cercanas);
          this.fechaActualizacion.set(respuestas[0]?.Fecha ?? '');
          this.nombreLocalidad.set('Cerca de ti');
          this.filtroNombre.set('');
          this.pagina.set(1);
          this.estado.set('listo');
          this.desplazarArriba();
        },
        error: error => {
          console.error('Error consultando las gasolineras cercanas', error);
          // «error» y no «listo» con la lista vacía: decir que no hay gasolineras cuando el
          // problema es del servidor confunde.
          this.estado.set('error');
          this.resultados.set([]);
          this.alertas.error('Error de conexión', 'No se pudieron descargar los datos del Ministerio.');
        }
      });
  }

  // --- Interacción ---

  /** La estrella refleja si la gasolinera ya está guardada. */
  esFavorita(gasolinera: Gasolinera): boolean {
    const guardadas = this.favoritos.favoritos();
    return guardadas.some(g => g.latitud === gasolinera.latitud && g.longitud === gasolinera.longitud);
  }

  guardar(gasolinera: Gasolinera) {
    if (this.esFavorita(gasolinera)) {
      this.favoritos.deleteFavoritos(gasolinera);
      this.alertas.info(`${gasolinera.rotulo} quitada de favoritos`);
      return;
    }
    this.favoritos.setFavoritos(gasolinera);
    this.alertas.exito(`${gasolinera.rotulo} guardada en favoritos`);
  }

  verEn(vista: FormaDeVer) {
    this.vista.set(vista);
    this.preferencias.set('vista', vista);
    // El panel de búsqueda ocupa casi toda la pantalla en móvil: sin esto, al pedir el
    // mapa se queda fuera de la vista y parece que no ha pasado nada.
    this.desplazarAResultados();
  }

  /**
   * Cambia el radio de «cerca de mí». Si ya se está viendo una búsqueda por ubicación, se repite
   * con el radio nuevo sobre la misma posición, sin volver a pedir el GPS: las provincias ya
   * descargadas salen de la caché.
   */
  elegirRadio(radio: RadioKm) {
    if (radio === this.radioKm()) {
      return;
    }
    this.radioKm.set(radio);
    this.preferencias.set('radio', String(radio));

    const posicion = this.ubicacion.ultimaPosicion();
    if (this.busquedaPorUbicacion() && posicion) {
      this.buscarCercanas(posicion.latitud, posicion.longitud);
    }
  }

  /** Si está abierta ahora, con el texto de la etiqueta. Se recalcula cada minuto. */
  aperturaDe(gasolinera: Gasolinera): Apertura {
    return estadoApertura(gasolinera.horario, this.ahora(), gasolinera.idProvincia);
  }

  alternarSoloAbiertas() {
    const activo = !this.soloAbiertas();
    this.soloAbiertas.set(activo);
    this.preferencias.set('soloAbiertas', activo ? '1' : '');
  }

  ordenarPor(criterio: CriterioOrden) {
    this.ordenElegido.set(criterio);
    this.preferencias.set('orden', criterio);
  }

  /** Activar la calculadora es pedir el coste total: la lista pasa a ordenarse por él. */
  alternarCalculadora() {
    const activa = !this.modoCalculadora();
    this.modoCalculadora.set(activa);
    if (activa) {
      this.ordenarPor('coste');
    }
  }

  abrirFicha(gasolinera: Gasolinera) {
    this.fichaAbierta.set(gasolinera);
  }

  cerrarFicha() {
    this.fichaAbierta.set(null);
  }

  irAPagina(pagina: number) {
    if (pagina < 1 || pagina > this.totalPaginas()) {
      return;
    }
    this.pagina.set(pagina);
    this.desplazarArriba();
  }

  vaciarFiltroNombre() {
    this.filtroNombre.set('');
  }

  enlaceMapa(gasolinera: Gasolinera): string {
    return `https://www.google.es/maps/place/${gasolinera.latitud},${gasolinera.longitud}`;
  }

  private desplazarArriba() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private desplazarAResultados() {
    queueMicrotask(() => {
      document.querySelector('.resultados')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}
