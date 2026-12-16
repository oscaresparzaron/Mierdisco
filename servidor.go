
package main

import (
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"time"
)

func main() {
	exe, err := os.Executable()
	if err != nil {
		log.Fatal(err)
	}

	carpeta := filepath.Dir(exe)

	direccion := "127.0.0.1:8000"

	servidor, err := net.Listen("tcp", direccion)
	if err != nil {
		log.Fatal("No se puede iniciar el servidor. ¿Está ocupado el puerto 8000?")
	}

	archivos := http.FileServer(http.Dir(carpeta))

	http.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate")
		archivos.ServeHTTP(w, r)
	}))

	fmt.Println("================================")
	fmt.Println("      CATALOGO DE PELICULAS")
	fmt.Println("================================")
	fmt.Println()
	fmt.Println("Servidor iniciado correctamente.")
	fmt.Println("http://localhost:8000")
	fmt.Println()
	fmt.Println("Pulsa CTRL+C para cerrar.")

	go func() {
		time.Sleep(time.Second)
		exec.Command("rundll32", "url.dll,FileProtocolHandler",
			"http://localhost:8000").Start()
	}()

	log.Fatal(http.Serve(servidor, nil))
}
