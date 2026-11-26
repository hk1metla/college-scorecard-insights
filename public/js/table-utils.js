// Table Utilities - Pagination, Search, Filtering, and Sorting
function initializeTable(tableId, options = {}) {
    const table = document.getElementById(tableId);
    if (!table) return;
    const tbody = table.querySelector('tbody');
    const allRows = Array.from(tbody.querySelectorAll('tr'));

    let currentPage = 1;
    let rowsPerPageSelect = document.getElementById(options.rowsPerPage);
    let rowsPerPage = rowsPerPageSelect ? parseInt(rowsPerPageSelect.value) : (options.pagination ? 25 : 999999);
    let filteredRows = [...allRows];
    let currentSort = { column: null, direction: 'asc' };

    // Populate state filter
    if (options.stateFilter) {
        const stateFilter = document.getElementById(options.stateFilter);
        const states = new Set();
        allRows.forEach(row => {
            const state = row.dataset.state;
            if (state) states.add(state);
        });
        Array.from(states).sort().forEach(state => {
            const option = document.createElement('option');
            option.value = state;
            option.textContent = state;
            stateFilter.appendChild(option);
        });
    }

    // Search functionality
    if (options.searchInput) {
        const searchInput = document.getElementById(options.searchInput);
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                const searchTerm = e.target.value.toLowerCase();
                filteredRows = allRows.filter(row => {
                    const text = row.textContent.toLowerCase();
                    return text.includes(searchTerm);
                });
                currentPage = 1;
                applyFiltersAndPagination();
            });
        }
    }

    // State filter
    if (options.stateFilter) {
        const stateFilter = document.getElementById(options.stateFilter);
        if (stateFilter) {
            stateFilter.addEventListener('change', (e) => {
                const selectedState = e.target.value;
                if (selectedState) {
                    filteredRows = allRows.filter(row => row.dataset.state === selectedState);
                } else {
                    filteredRows = [...allRows];
                }
                currentPage = 1;
                applyFiltersAndPagination();
            });
        }
    }

    // Rows per page
    if (options.rowsPerPage) {
        const rowsPerPageSelect = document.getElementById(options.rowsPerPage);
        if (rowsPerPageSelect) {
            rowsPerPageSelect.addEventListener('change', (e) => {
                rowsPerPage = parseInt(e.target.value);
                currentPage = 1;
                applyFiltersAndPagination();
            });
        }
    }

    // Sorting
    const headers = table.querySelectorAll('th.sortable');
    headers.forEach(header => {
        header.addEventListener('click', () => {
            const column = header.dataset.column;
            if (currentSort.column === column) {
                currentSort.direction = currentSort.direction === 'asc' ? 'desc' : 'asc';
            } else {
                currentSort.column = column;
                currentSort.direction = 'asc';
            }

            // Update header classes
            headers.forEach(h => {
                h.classList.remove('sorted-asc', 'sorted-desc');
            });
            header.classList.add(currentSort.direction === 'asc' ? 'sorted-asc' : 'sorted-desc');

            sortRows();
            applyFiltersAndPagination();
        });
    });

    function sortRows() {
        const columnIndex = Array.from(table.querySelectorAll('th')).findIndex(
            th => th.dataset.column === currentSort.column
        );

        filteredRows.sort((a, b) => {
            const aValue = a.cells[columnIndex]?.textContent.trim() || '';
            const bValue = b.cells[columnIndex]?.textContent.trim() || '';

            // Try numeric comparison first
            const aNum = parseFloat(aValue.replace(/[^0-9.-]/g, ''));
            const bNum = parseFloat(bValue.replace(/[^0-9.-]/g, ''));

            if (!isNaN(aNum) && !isNaN(bNum)) {
                return currentSort.direction === 'asc' ? aNum - bNum : bNum - aNum;
            }

            // Fallback to string comparison
            return currentSort.direction === 'asc'
                ? aValue.localeCompare(bValue)
                : bValue.localeCompare(aValue);
        });
    }

    // Pagination
    if (options.pagination) {
        const prevBtn = document.getElementById('prevPage');
        const nextBtn = document.getElementById('nextPage');
        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                if (currentPage > 1) {
                    currentPage--;
                    applyFiltersAndPagination();
                }
            });
        }

        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                const totalPages = Math.ceil(filteredRows.length / rowsPerPage);
                if (currentPage < totalPages) {
                    currentPage++;
                    applyFiltersAndPagination();
                }
            });
        }
    }

    function applyFiltersAndPagination() {
        // Hide all rows
        allRows.forEach(row => row.style.display = 'none');

        // Calculate pagination
        const start = (currentPage - 1) * rowsPerPage;
        const end = start + rowsPerPage;
        const pageRows = filteredRows.slice(start, end);

        // Show current page rows
        pageRows.forEach(row => row.style.display = '');

        // Update pagination info
        if (options.pagination) {
            const totalPages = Math.ceil(filteredRows.length / rowsPerPage);
            const pageInfo = document.getElementById('pageInfo');
            const prevBtn = document.getElementById('prevPage');
            const nextBtn = document.getElementById('nextPage');

            if (pageInfo) pageInfo.textContent = `Page ${currentPage} of ${totalPages} (${filteredRows.length} results)`;
            if (prevBtn) prevBtn.disabled = currentPage === 1;
            if (nextBtn) nextBtn.disabled = currentPage === totalPages || totalPages === 0;
        }
    }

    // Initial render
    applyFiltersAndPagination();
}
