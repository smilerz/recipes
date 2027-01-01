(function(){

    // this runs on somebody else's page: it loads nothing from anywhere (guarded by __tests__/sinks.test.ts)
    (window.bookmarkletTandoor = function() {
        let recipe = document.documentElement.outerHTML
        let windowName = "ImportRecipe"
        let url = localStorage.getItem('importURL')
        let redirect = localStorage.getItem('redirectURL')
        let token = localStorage.getItem('token')
        let params = { 'url': window.location.protocol + '//' + window.location.host + window.location.pathname, 'html' : recipe};

        const xhr = new XMLHttpRequest();
        xhr.open('POST', url, true);
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.setRequestHeader('Authorization', 'Bearer ' + token);

        // listen for `onload` event
        xhr.onload = () => {
            // process response
            if (xhr.readyState == 4 && xhr.status == 201) {
                // parse JSON data
                window.open(redirect.concat('?bookmarklet_import=', JSON.parse(xhr.response).id) )
            } else {
                console.error('Error!');
            }
        };
        xhr.send(JSON.stringify(params));
    })();
})();
